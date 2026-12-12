import { isDesktopApp } from '@/lib/printer-desktop';
import { isOfflineFirstEnabled } from '@/lib/offline-feature';

export type OfflineSwStatus =
  | 'unsupported'
  | 'disabled-desktop'
  | 'disabled-dev'
  | 'unregistered'
  | 'active'
  | 'update-available'
  | 'error';

export interface OfflineSwState {
  status: OfflineSwStatus;
  updateAvailable: boolean;
  lastError?: string;
}

let state: OfflineSwState = {
  status: 'unregistered',
  updateAvailable: false,
};
let registrationRef: ServiceWorkerRegistration | null = null;
let registeringPromise: Promise<void> | null = null;
let controllerChangeWired = false;
const listeners = new Set<() => void>();

function updateState(next: Partial<OfflineSwState>) {
  state = { ...state, ...next };
  listeners.forEach(fn => {
    try { fn(); } catch { }
  });
}

export function getOfflineSwState(): OfflineSwState {
  return state;
}

export function subscribeOfflineSw(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Registra o Service Worker (/sw.js) apenas quando o tenant participa do piloto Offline-First.
 */
export async function registerOfflineSw(tenantSlug?: string | null): Promise<void> {
  if (!isOfflineFirstEnabled(tenantSlug)) return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    updateState({ status: 'unsupported', updateAvailable: false });
    return;
  }
  if (isDesktopApp() || window.location.protocol === 'file:') {
    updateState({ status: 'disabled-desktop', updateAvailable: false });
    return;
  }
  if (!import.meta.env.PROD) {
    updateState({ status: 'disabled-dev', updateAvailable: false });
    return;
  }
  if (registrationRef) return;
  if (registeringPromise) return registeringPromise;

  registeringPromise = (async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      registrationRef = reg;
      if (reg.waiting) {
        updateState({ status: 'update-available', updateAvailable: true, lastError: undefined });
      } else {
        updateState({ status: 'active', updateAvailable: false, lastError: undefined });
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            updateState({ status: 'update-available', updateAvailable: true });
          }
        });
      });
    } catch (err) {
      updateState({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      });
    } finally {
      registeringPromise = null;
    }
  })();

  return registeringPromise;
}

/**
 * Aplica imediatamente uma atualização pendente do Service Worker.
 */
export async function applySwUpdate(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const waiting = registrationRef?.waiting;
  if (!waiting) {
    window.location.reload();
    return;
  }
  if (!controllerChangeWired) {
    controllerChangeWired = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  }
  waiting.postMessage({ type: 'SKIP_WAITING' });
  window.setTimeout(() => {
    window.location.reload();
  }, 1500);
}
