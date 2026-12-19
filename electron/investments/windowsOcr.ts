import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ScreenshotImageInput } from '../../src/shared/types';

const execFileAsync = promisify(execFile);
const OCR_TIMEOUT_MS = 15_000;

function extractImageBytes(image: ScreenshotImageInput): {
  buffer: Buffer;
  ext: string;
} | null {
  if (!image?.dataUrl || typeof image.dataUrl !== 'string') {
    return null;
  }

  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(image.dataUrl.trim());
  const mime = (dataUrlMatch?.[1] || image.mimeType || 'image/png').toLowerCase();
  const base64 = (dataUrlMatch?.[2] || image.dataUrl).replace(/\s+/g, '');
  if (!base64) return null;

  try {
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) return null;

    let ext = 'png';
    if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
    else if (mime.includes('webp')) ext = 'webp';
    else if (mime.includes('bmp')) ext = 'bmp';

    return { buffer, ext };
  } catch {
    return null;
  }
}

const POWERSHELL_OCR_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapInterpolationMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.ExifOrientationMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.ColorManagementMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Media.Ocr, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRT($AsyncOp, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($AsyncOp))
  return $netTask.GetAwaiter().GetResult()
}

$file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:CASHTRACK_OCR_IMAGE)) ([Windows.Storage.StorageFile])
$stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) { exit 0 }

  $maxDim = [uint32][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
  $origW = [uint32]$decoder.PixelWidth
  $origH = [uint32]$decoder.PixelHeight
  $scale = 2.0
  if (($origW * $scale) -gt $maxDim -or ($origH * $scale) -gt $maxDim) {
    $maxOrig = [Math]::Max([double]$origW, [double]$origH)
    $scale = if ($maxOrig -gt 0) { [Math]::Min(2.0, ($maxDim - 4) / $maxOrig) } else { 1.0 }
  }

  $bitmap = $null
  if ($scale -gt 1.05) {
    $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
    $transform.ScaledWidth = [uint32][Math]::Round($origW * $scale)
    $transform.ScaledHeight = [uint32][Math]::Round($origH * $scale)
    $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
    $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync(
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
      $transform,
      [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
    )) ([Windows.Graphics.Imaging.SoftwareBitmap])
  } else {
    $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  }

  $result = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $words = New-Object System.Collections.Generic.List[object]
  foreach ($ocrLine in $result.Lines) {
    foreach ($w in $ocrLine.Words) {
      $r = $w.BoundingRect
      $words.Add([pscustomobject]@{
        Text = $w.Text
        Left = [double]$r.X
        Top = [double]$r.Y
        Width = [double]$r.Width
        Height = [double]$r.Height
        CenterY = [double]$r.Y + ([double]$r.Height / 2.0)
      })
    }
  }

  if ($words.Count -eq 0) { exit 0 }

  $avgH = ($words | Measure-Object -Property Height -Average).Average
  $rowTolerance = [Math]::Max(8.0, $avgH * 0.6)
  $sorted = $words | Sort-Object -Property Top, Left

  $rows = New-Object System.Collections.Generic.List[object]
  foreach ($w in $sorted) {
    $placed = $false
    for ($i = $rows.Count - 1; $i -ge 0; $i--) {
      if ([Math]::Abs($w.CenterY - $rows[$i].RefY) -le $rowTolerance) {
        $rows[$i].Words.Add($w)
        $placed = $true
        break
      }
    }
    if (-not $placed) {
      $list = New-Object System.Collections.Generic.List[object]
      $list.Add($w)
      $rows.Add([pscustomobject]@{ RefY = $w.CenterY; Words = $list })
    }
  }

  foreach ($row in ($rows | Sort-Object -Property RefY)) {
    $ordered = $row.Words | Sort-Object -Property Left
    $sb = New-Object System.Text.StringBuilder
    $prevRight = $null
    foreach ($w in $ordered) {
      if ($null -ne $prevRight) {
        $gap = $w.Left - $prevRight
        if ($gap -gt ($w.Height * 1.4)) {
          [void]$sb.Append('  ')
        } else {
          [void]$sb.Append(' ')
        }
      }
      [void]$sb.Append($w.Text)
      $prevRight = $w.Left + $w.Width
    }
    Write-Output $sb.ToString()
  }
} finally {
  if ($null -ne $stream) { $stream.Dispose() }
}
`.trim();

export async function extractTextFromImageWindowsOcr(
  image: ScreenshotImageInput
): Promise<string | null> {
  if (process.platform !== 'win32') {
    return null;
  }

  const parsed = extractImageBytes(image);
  if (!parsed) {
    return null;
  }

  const tempPath = path.join(os.tmpdir(), `cashtrack-ocr-${randomUUID()}.${parsed.ext}`);

  try {
    await writeFile(tempPath, parsed.buffer);

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', POWERSHELL_OCR_SCRIPT],
      {
        env: {
          ...process.env,
          CASHTRACK_OCR_IMAGE: tempPath,
        },
        timeout: OCR_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      }
    );

    const text = (stdout ?? '').trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  } finally {
    await unlink(tempPath).catch(() => {});
  }
}
