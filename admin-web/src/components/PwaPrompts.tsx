import { useEffect, useState } from 'react';

import {
  applyUpdate,
  initPwa,
  promptInstall,
  subscribeInstallAvailable,
  subscribeUpdateReady,
} from '../lib/pwa';
import { enableWebPush } from '../lib/webPush';

/**
 * PWA chrome (Notifs & State §8.2): install invitation, "New version
 * available" toast that waits for the user before reloading, and the plain
 * offline notice. No prompt appears on load without a user action except the
 * small install card the browser itself offered.
 */
export function PwaPrompts() {
  const [updateReady, setUpdateReady] = useState(false);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [pushDismissed, setPushDismissed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    initPwa();
    const offUpdate = subscribeUpdateReady(setUpdateReady);
    const offInstall = subscribeInstallAvailable(setInstallAvailable);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      offUpdate();
      offInstall();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return (
    <>
      {!online ? (
        <div className="pwa-offline" role="status">
          You are offline. Changes cannot be saved until the connection returns.
        </div>
      ) : null}
      {installAvailable && !installDismissed ? (
        <div className="pwa-install" role="region" aria-label="Install Gabfix Operations">
          <div className="pwa-install-text">
            <strong>Install Gabfix Ops</strong>
            <span>Add the console to this device for quick access and alerts.</span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={() =>
              void promptInstall().then((choice) => {
                if (choice !== 'accepted') setInstallDismissed(true);
              })
            }
          >
            Install
          </button>
          <button type="button" className="text-btn" onClick={() => setInstallDismissed(true)}>
            Not now
          </button>
        </div>
      ) : null}
      {updateReady ? (
        <div className="pwa-update" role="status">
          <span>New version available</span>
          <button type="button" className="btn btn-primary btn-small" onClick={() => void applyUpdate()}>
            Reload
          </button>
        </div>
      ) : null}
      {!pushDismissed &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.isSecureContext &&
      Notification.permission === 'default' ? (
        <div className="pwa-install" role="region" aria-label="Enable alerts">
          <div className="pwa-install-text">
            <strong>Enable desktop alerts</strong>
            <span>Turn on alerts to hear about new bookings, cash and tickets on this device.</span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={pushBusy}
            onClick={() => {
              setPushBusy(true);
              void enableWebPush()
                .catch(() => undefined)
                .finally(() => {
                  setPushBusy(false);
                  setPushDismissed(true);
                });
            }}
          >
            {pushBusy ? 'Turning on…' : 'Enable alerts'}
          </button>
          <button type="button" className="text-btn" onClick={() => setPushDismissed(true)}>
            Not now
          </button>
        </div>
      ) : null}
    </>
  );
}
