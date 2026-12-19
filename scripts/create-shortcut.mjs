import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function main() {
  if (process.platform !== 'win32') {
    throw new Error('scripts/create-shortcut.mjs is only supported on Windows.');
  }

  const electronExe = path.join(rootDir, 'node_modules', 'electron', 'dist', 'electron.exe');
  const mainEntry = path.join(rootDir, 'dist-electron', 'main.cjs');
  const iconPath = path.join(rootDir, 'assets', 'cashtrack.ico');

  if (!fs.existsSync(electronExe)) {
    throw new Error(`Electron executable not found at ${electronExe}. Run "npm install" first.`);
  }
  if (!fs.existsSync(mainEntry)) {
    throw new Error(`Built Electron entry not found at ${mainEntry}. Run "npm run build" first.`);
  }
  if (!fs.existsSync(iconPath)) {
    throw new Error(`App icon not found at ${iconPath}. Run "node scripts/generate-icons.mjs" first.`);
  }

  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not defined.');
  }

  const programsDir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const shortcutPath = path.join(programsDir, 'CashTrack.lnk');

  const psScript = [
    '$ErrorActionPreference = "Stop"',
    '$programsDir = Split-Path -Parent $env:CT_SHORTCUT_PATH',
    'if (-not (Test-Path $programsDir)) { New-Item -ItemType Directory -Path $programsDir -Force | Out-Null }',
    '$shell = New-Object -ComObject WScript.Shell',
    '$shortcut = $shell.CreateShortcut($env:CT_SHORTCUT_PATH)',
    '$shortcut.TargetPath = $env:CT_TARGET_PATH',
    '$shortcut.Arguments = $env:CT_ARGUMENTS',
    '$shortcut.WorkingDirectory = $env:CT_WORKING_DIR',
    '$shortcut.Description = $env:CT_DESCRIPTION',
    '$shortcut.IconLocation = $env:CT_ICON_LOCATION',
    '$shortcut.Save()',
    '$verify = $shell.CreateShortcut($env:CT_SHORTCUT_PATH)',
    'Write-Output ("ShortcutPath=" + $env:CT_SHORTCUT_PATH)',
    'Write-Output ("TargetPath=" + $verify.TargetPath)',
    'Write-Output ("Arguments=" + $verify.Arguments)',
    'Write-Output ("WorkingDirectory=" + $verify.WorkingDirectory)',
    'Write-Output ("Description=" + $verify.Description)',
    'Write-Output ("IconLocation=" + $verify.IconLocation)',
  ].join('; ');

  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  const res = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        CT_SHORTCUT_PATH: shortcutPath,
        CT_TARGET_PATH: electronExe,
        CT_ARGUMENTS: `"${rootDir}"`,
        CT_WORKING_DIR: rootDir,
        CT_DESCRIPTION: 'CashTrack App - Personal Money & Groww Investments Tracker',
        CT_ICON_LOCATION: `${iconPath},0`,
      },
    }
  );

  if (res.status !== 0) {
    const details = (res.stderr || res.stdout || '').trim();
    throw new Error(`Failed to create Start Menu shortcut: ${details || `exit code ${res.status}`}`);
  }

  console.log(res.stdout.trim());
}

try {
  main();
} catch (err) {
  console.error('[create-shortcut]', err instanceof Error ? err.message : err);
  process.exit(1);
}
