import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * Native modules that are not guaranteed to exist in the running build.
 *
 * A module-scope `import * as Notifications from 'expo-notifications'` pulls in
 * `expo-application` (and expo-crypto pulls in its own native module) while the bundle
 * is still evaluating. When the runtime has no such native module — a dev client built
 * before the module was added, Expo Go on another SDK, web without the `.web` build —
 * `requireNativeModule` throws at import time and takes the whole root layout down
 * before a single screen renders.
 *
 * Each accessor probes for the native module first, then imports on demand, so a missing
 * module disables the feature instead of crashing the app. Probing also keeps the module
 * registry from reporting the failed evaluation, which a bare `try/catch` around
 * `require` does not prevent.
 *
 * The `require` calls must keep their literal strings: Metro only bundles ids it can see
 * at build time, so these accessors cannot be collapsed into one parameterised helper.
 */

type NotificationsModule = typeof import('expo-notifications');
type CryptoModule = typeof import('expo-crypto');
type DeviceModule = typeof import('expo-device');
type LocalAuthModule = typeof import('expo-local-authentication');
type AudioModule = typeof import('expo-audio');
type NetworkModule = typeof import('expo-network');

// Metro rewrites `require` with a static string at build time.
declare const require: (id: string) => unknown;

/**
 * The modules `expo-notifications` pulls in from other packages at import time. Its own
 * native modules are registered under a dozen different names, so they are left to the
 * `try/catch`; these two are the ones a build made before the package was installed is
 * missing, and probing for them keeps that case quiet.
 */
const NOTIFICATION_MODULES = ['ExpoApplication', 'ExpoDevice'];

/**
 * Whether every native module behind a feature is present. Web always answers true:
 * those packages ship a `.web` build that the bundler resolves instead, and there is no
 * native module to probe for.
 */
const hasNativeModules = (names: string[]): boolean => {
  if (Platform.OS === 'web') return true;
  return names.every((name) => requireOptionalNativeModule(name) != null);
};

/** expo-notifications, or null when this build has no notifications module. */
export function getNotifications(): NotificationsModule | null {
  if (!hasNativeModules(NOTIFICATION_MODULES)) return null;
  try {
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}

/**
 * expo-crypto, or null when this build has no crypto module. Callers fall back to Web
 * Crypto where it exists — the login screen's PKCE helpers do exactly that.
 */
export function getCrypto(): CryptoModule | null {
  if (!hasNativeModules(['ExpoCrypto'])) return null;
  try {
    return require('expo-crypto') as CryptoModule;
  } catch {
    return null;
  }
}

/** expo-device, or null when this build has no device module. Device names are cosmetic. */
export function getDevice(): DeviceModule | null {
  if (!hasNativeModules(['ExpoDevice'])) return null;
  try {
    return require('expo-device') as DeviceModule;
  } catch {
    return null;
  }
}

/**
 * expo-local-authentication, or null when the build cannot ask for a fingerprint. The
 * app-lock gate and the security screen treat null as "no biometrics on this device".
 */
export function getLocalAuthentication(): LocalAuthModule | null {
  if (!hasNativeModules(['ExpoLocalAuthentication'])) return null;
  try {
    return require('expo-local-authentication') as LocalAuthModule;
  } catch {
    return null;
  }
}

/** expo-audio, or null when this build cannot play the message chime. */
export function getAudio(): AudioModule | null {
  if (!hasNativeModules(['ExpoAudio'])) return null;
  try {
    return require('expo-audio') as AudioModule;
  } catch {
    return null;
  }
}

/** expo-network, or null when this build cannot read connectivity. Callers assume online. */
export function getNetwork(): NetworkModule | null {
  if (!hasNativeModules(['ExpoNetwork'])) return null;
  try {
    return require('expo-network') as NetworkModule;
  } catch {
    return null;
  }
}
