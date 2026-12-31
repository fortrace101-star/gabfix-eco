import { isStandalone } from './pwa';
import { staffApiBase } from './staff-api';
import { supabase } from './supabase';

/**
 * Web Push subscription for the console browser (Notifs & State §8.3–8.4).
 * Permission is only requested from a user gesture via `enableWebPush`.
 */

const VAPID_PUBLIC_KEY =
  (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ||
  'BH9a3YwVHK-Hm_E0SBUSIuxIUTanuf0OVvrNZUs4RBxyxlX4ciz4x-oJU-wlyq2GbsdCY_xAvDTIPdHTljUBw0s';

export type WebPushState =
  | 'checking'
  | 'unsupported'
  | 'ios-needs-install'
  | 'denied'
  | 'default'
  | 'subscribed'
  | 'error';

export type WebPushInfo = {
  state: WebPushState;
  /** Short line to show under the control. */
  message: string;
  canEnable: boolean;
  canTest: boolean;
};

const isIos = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const iPadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || iPadOs;
};

function baseUnsupportedReason(): string | null {
  if (typeof window === 'undefined') return 'Notifications are only available in the browser.';
  if (!window.isSecureContext) return 'Alerts need a secure (https) connection.';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'This browser does not support web alerts. Use Chrome, Edge, Firefox or Safari 16.4+.';
  }
  if (!VAPID_PUBLIC_KEY) return 'Web alerts are not configured for this build.';
  if (isIos() && !isStandalone()) {
    return 'On iPhone and iPad, add Gabfix Ops to the Home Screen first, then turn alerts on from the installed app.';
  }
  return null;
}

export function webPushSupportMessage(): string | null {
  return baseUnsupportedReason();
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalised = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(normalised);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export async function getWebPushInfo(): Promise<WebPushInfo> {
  const unsupported = baseUnsupportedReason();
  if (unsupported) {
    const iosInstall = isIos() && !isStandalone() && Boolean(VAPID_PUBLIC_KEY);
    return {
      state: iosInstall ? 'ios-needs-install' : 'unsupported',
      message: unsupported,
      canEnable: false,
      canTest: false,
    };
  }
  if (Notification.permission === 'denied') {
    return {
      state: 'denied',
      message: 'Alerts are blocked. Allow notifications for this site in your browser settings, then reload.',
      canEnable: false,
      canTest: false,
    };
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (Notification.permission === 'granted' && subscription) {
      if (!sameApplicationServerKey(subscription)) {
        return {
          state: 'default',
          message: 'This browser alert registration is out of date. Turn alerts on again.',
          canEnable: true,
          canTest: false,
        };
      }
      return {
        state: 'subscribed',
        message: 'Alerts are on for this browser.',
        canEnable: false,
        canTest: true,
      };
    }
  } catch {
    // Fall through to the default state; enabling will surface any error.
  }
  return {
    state: 'default',
    message: 'Turn on alerts to hear about new bookings, cash and tickets on this device.',
    canEnable: true,
    canTest: false,
  };
}

export async function enableWebPush(): Promise<WebPushInfo> {
  const unsupported = baseUnsupportedReason();
  if (unsupported) {
    return getWebPushInfo();
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return getWebPushInfo();
  }
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameApplicationServerKey(subscription)) {
    await supabase.rpc('unregister_web_push', { p_endpoint: subscription.endpoint });
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  const serialised = subscription.toJSON();
  const keys = serialised.keys;
  if (!serialised.endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error('This browser did not return a complete push subscription.');
  }
  const { error } = await supabase.rpc('register_web_push', {
    p_endpoint: serialised.endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error(error.message);
  return getWebPushInfo();
}

export async function disableWebPush(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await supabase.rpc('unregister_web_push', { p_endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  } catch {
    // Sign-out must proceed even if the browser refuses.
  }
}

function sameApplicationServerKey(subscription: PushSubscription): boolean {
  if (!VAPID_PUBLIC_KEY) return true;
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const expected = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  const actual = new Uint8Array(current as ArrayBuffer);
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < actual.length; i += 1) {
    if (actual[i] !== expected[i]) return false;
  }
  return true;
}

/** Re-registers an existing subscription (e.g. after pushsubscriptionchange). */
export async function resyncWebPush(): Promise<void> {
  if (baseUnsupportedReason() || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;

    // A subscription made with a different VAPID public key can never be delivered
    // by the current server. Replace it so the next enable creates a matching one.
    if (!sameApplicationServerKey(subscription)) {
      await supabase.rpc('unregister_web_push', { p_endpoint: subscription.endpoint });
      await subscription.unsubscribe();
      return;
    }

    const serialised = subscription.toJSON();
    const keys = serialised.keys;
    if (!serialised.endpoint || !keys?.p256dh || !keys?.auth) return;
    await supabase.rpc('register_web_push', {
      p_endpoint: serialised.endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
      p_user_agent: navigator.userAgent.slice(0, 300),
    });
  } catch {
    // The next enable attempt retries.
  }
}

export async function sendTestNotification(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to send a test alert.');
  const response = await fetch(`${staffApiBase}/notifications/test-push`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message ?? `Test alert failed (${response.status}).`);
  }
}

/** Runs the browser-side message bridge (notification click, subscription change). */
export function onServiceWorkerMessage(
  handlers: { onNotificationClick?: (data: Record<string, unknown>) => void },
): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const listener = (event: MessageEvent) => {
    const payload = event.data as
      | { type?: string; route?: string; notificationId?: string; data?: Record<string, unknown> }
      | undefined;
    if (!payload?.type) return;
    if (payload.type === 'NOTIFICATION_CLICK') {
      handlers.onNotificationClick?.({
        ...(payload.data ?? {}),
        route: payload.route ?? payload.data?.route ?? '/',
        notificationId: payload.notificationId ?? payload.data?.notificationId,
      });
    } else if (payload.type === 'PUSH_SUBSCRIPTION_CHANGED') {
      void resyncWebPush();
    }
  };
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}
