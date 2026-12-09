import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * Native modules that are not guaranteed to exist in the running build.
 *
 * `expo-notifications` imports `expo-application` at module scope, so a build made before
 * that package was installed throws `Cannot find native module 'ExpoApplication'` while the
 * bundle is still evaluating. A `try/catch` around `require` does not prevent that: the
 * module registry records the failed evaluation and the error still reaches the dev overlay.
 * Probing for the native module first means a missing module disables push instead of
 * crashing the app.
 *
 * The `require` calls must keep their literal strings: Metro only bundles ids it can see at
 * build time, so these accessors cannot be collapsed into one parameterised helper.
 */

export type NotificationsModule = typeof import('expo-notifications');

// Metro rewrites `require` with a static string at build time.
declare const require: (id: string) => unknown;

/** expo-notifications, or null when this build has no notifications module. */
export function getNotifications(): NotificationsModule | null {
  if (Platform.OS === 'web') return null;
  if (requireOptionalNativeModule('ExpoApplication') == null) return null;
  try {
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}
