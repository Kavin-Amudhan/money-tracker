import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import type { ThemeMode } from '../src/shared/types';
import { CashTrackDb } from './db/database';
import { CashTrackRepository } from './db/repositories';
import { registerIpcHandlers } from './ipc/handlers';

let mainWindow: BrowserWindow | null = null;
let dbInstance: CashTrackDb | null = null;

app.setName('CashTrack');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.cashtrack.app');
}

function resolveAppIconPath(): string | undefined {
  const names = process.platform === 'win32' ? ['cashtrack.ico', 'cashtrack.png'] : ['cashtrack.png', 'cashtrack.ico'];
  const candidates: string[] = [];
  for (const name of names) {
    candidates.push(path.join(__dirname, '../assets', name));
  }
  if (process.resourcesPath) {
    for (const name of names) {
      candidates.push(
        path.join(process.resourcesPath, 'assets', name),
        path.join(process.resourcesPath, name),
      );
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });
}

function getTitleBarOverlay(theme: ThemeMode): { color: string; symbolColor: string; height: number } {
  const isDark = theme === 'dark';
  return {
    color: isDark ? '#09090b' : '#fafafa',
    symbolColor: isDark ? '#a1a1aa' : '#52525b',
    height: 32,
  };
}

async function createMainWindow(initialTheme: ThemeMode): Promise<void> {
  const icon = resolveAppIconPath();
  const isDark = initialTheme === 'dark';
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: isDark ? '#09090b' : '#fafafa',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    ...(process.platform === 'win32' ? { titleBarOverlay: getTitleBarOverlay(initialTheme) } : {}),
    title: 'CashTrack',
    ...(icon ? { icon } : {}),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow = win;
  win.setMenuBarVisibility(false);

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && !input.control && !input.alt && !input.meta) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = devServerUrl && targetUrl.startsWith(devServerUrl);
    const allowedFile = !devServerUrl && targetUrl.startsWith('file://');
    if (!allowedDev && !allowedFile) {
      event.preventDefault();
      if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  if (devServerUrl) {
    await win.loadURL(devServerUrl);
  } else {
    await win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  try {
    const dbPath = path.join(app.getPath('userData'), 'cashtrack.db');
    dbInstance = await CashTrackDb.create({ dbPath });
    const repo = new CashTrackRepository(dbInstance);
    repo.seedDefaults();
    const initialTheme = repo.getSettings().theme;
    registerIpcHandlers(repo, {
      onThemeChanged: (theme) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setBackgroundColor(theme === 'dark' ? '#09090b' : '#fafafa');
          if (process.platform === 'win32') {
            mainWindow.setTitleBarOverlay(getTitleBarOverlay(theme));
          }
        }
      },
    });
    await createMainWindow(initialTheme);
  } catch (err) {
    console.error('Failed to initialize CashTrack:', err);
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  app.quit();
});

app.on('before-quit', () => {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
});
