/// <reference types="vite/client" />
import type { CashTrackApi } from './shared/ipc';

declare global {
  interface Window {
    cashtrack: CashTrackApi;
  }
}

export {};
