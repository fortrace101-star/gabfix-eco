import { useCallback, useEffect, useState } from 'react';

import {
  enableWebPush,
  getWebPushInfo,
  resyncWebPush,
  sendTestNotification,
  type WebPushInfo,
} from '../lib/webPush';
import { Icon } from './Icon';

/**
 * "Enable desktop & phone alerts" control (Notifs & State §8.3–8.4). Used in
 * the bell popover footer (compact) and on Settings → Notifications.
 * Permission is only requested when the user presses the button.
 */
export function WebPushCard({ compact = false }: { compact?: boolean }) {
  const [info, setInfo] = useState<WebPushInfo | null>(null);
  const [busy, setBusy] = useState<'enable' | 'test' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void getWebPushInfo()
      .then((next) => {
        setInfo(next);
        // Heal the case where the browser still has a subscription but the DB row
        // is missing (for example after a local reset or a manual delete).
        if (next.state === 'subscribed') {
          void resyncWebPush();
        }
      })
      .catch(() =>
        setInfo({
          state: 'error',
          message: 'Could not read alert settings for this browser.',
          canEnable: false,
          canTest: false,
        }),
      );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const enable = async () => {
    setBusy('enable');
    setNote(null);
    try {
      setInfo(await enableWebPush());
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not turn on alerts.');
      refresh();
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setNote(null);
    try {
      await sendTestNotification();
      setNote('Test alert sent. It should arrive in a moment.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Test alert failed.');
    } finally {
      setBusy(null);
    }
  };

  if (compact) {
    if (!info || (info.state as string) === 'subscribed') return null;
    return (
      <div className="webpush-compact">
        <div className="webpush-compact-text">
          <strong>{info.state === 'subscribed' ? 'Alerts on for this browser' : 'Desktop & phone alerts'}</strong>
          <span>{info.message}</span>
        </div>
        <div className="webpush-actions">
          {info.canEnable ? (
            <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={() => void enable()}>
              {busy === 'enable' ? 'Turning on…' : 'Enable alerts'}
            </button>
          ) : null}
          {info.canTest ? (
            <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void test()}>
              {busy === 'test' ? 'Sending…' : 'Send test'}
            </button>
          ) : null}
        </div>
        {note ? <p className="webpush-note">{note}</p> : null}
      </div>
    );
  }

  return (
    <div className="webpush-card">
      <div className="webpush-head">
        <span className={`webpush-state ${info?.state ?? 'checking'}`}>
          <Icon name="bell" size={15} />
          {info?.state === 'subscribed'
            ? 'On for this browser'
            : info?.state === 'denied'
              ? 'Blocked in browser'
              : info?.state === 'unsupported' || info?.state === 'ios-needs-install'
                ? 'Not available here'
                : 'Off'}
        </span>
        <div className="webpush-actions">
          {info?.canEnable ? (
            <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={() => void enable()}>
              {busy === 'enable' ? 'Turning on…' : 'Enable desktop & phone alerts'}
            </button>
          ) : null}
          {info?.canTest ? (
            <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void test()}>
              {busy === 'test' ? 'Sending…' : 'Send test notification'}
            </button>
          ) : null}
        </div>
      </div>
      <p className="webpush-message">{info ? info.message : 'Checking this browser…'}</p>
      {note ? <p className="webpush-note">{note}</p> : null}
      <p className="webpush-fine">
        Android and desktop Chrome, Edge and Firefox work in the browser; installing the app makes alerts
        more reliable. Browser and phone "Do not disturb" settings can hold alerts back — the bell always
        keeps the history. Signing out turns alerts off on this browser.
      </p>
    </div>
  );
}
