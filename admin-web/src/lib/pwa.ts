/**
 * PWA plumbing (Notifs & State §8.2): service-worker registration, the
 * "New version available" handshake and the install prompt. Kept tiny and
 * dependency-free.
 */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let waitingWorker: ServiceWorker | null = null;
let reloading = false;
let installEvent: BeforeInstallPromptEvent | null = null;
let initialized = false;

const updateListeners = new Set<(ready: boolean) => void>();
const installListeners = new Set<(available: boolean) => void>();

export function subscribeUpdateReady(listener: (ready: boolean) => void): () => void {
  updateListeners.add(listener);
  listener(Boolean(waitingWorker));
  return () => updateListeners.delete(listener);
}

export function subscribeInstallAvailable(listener: (available: boolean) => void): () => void {
  installListeners.add(listener);
  listener(Boolean(installEvent));
  return () => installListeners.delete(listener);
}

function markWaiting(worker: ServiceWorker): void {
  waitingWorker = worker;
  updateListeners.forEach((listener) => listener(true));
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as BeforeInstallPromptEvent;
    installListeners.forEach((listener) => listener(true));
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    installListeners.forEach((listener) => listener(false));
  });

  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  const register = () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((registration) => {
        if (registration.waiting) markWaiting(registration.waiting);
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              markWaiting(installing);
            }
          });
        });
        // Check for a new build once an hour while the console stays open.
        window.setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
      })
      .catch(() => undefined);
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

export async function applyUpdate(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const worker = waitingWorker ?? registration?.waiting;
  if (!worker) return;
  worker.postMessage({ type: 'SKIP_WAITING' });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!installEvent) return 'unavailable';
  const event = installEvent;
  installEvent = null;
  installListeners.forEach((listener) => listener(false));
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome;
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}
