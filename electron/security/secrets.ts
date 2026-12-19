interface ElectronSafeStorage {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

function getSafeStorage(): ElectronSafeStorage | null {
  if (!process.versions?.electron) {
    return null;
  }
  try {
    if (typeof require === 'function') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electronMod = require('electron') as { safeStorage?: ElectronSafeStorage } | string;
      if (electronMod && typeof electronMod === 'object' && electronMod.safeStorage) {
        return electronMod.safeStorage;
      }
    }
  } catch {
    // Graceful fallback outside Electron main process
  }
  return null;
}

export function encryptSecret(plainText: string): string {
  if (!plainText) {
    return '';
  }
  const safeStorage = getSafeStorage();
  if (safeStorage) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        const encrypted = safeStorage.encryptString(plainText);
        return `enc:${encrypted.toString('base64')}`;
      }
    } catch {
      // Fall back to base64 encoding if OS keyring fails
    }
  }
  return `b64:${Buffer.from(plainText, 'utf8').toString('base64')}`;
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) {
    return '';
  }
  if (stored.startsWith('enc:')) {
    const payload = stored.slice(4);
    if (!payload) return '';
    const safeStorage = getSafeStorage();
    if (safeStorage) {
      try {
        if (safeStorage.isEncryptionAvailable()) {
          return safeStorage.decryptString(Buffer.from(payload, 'base64'));
        }
      } catch {
        return '';
      }
    }
    return '';
  }
  if (stored.startsWith('b64:')) {
    const payload = stored.slice(4);
    if (!payload) return '';
    try {
      return Buffer.from(payload, 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  return stored;
}
