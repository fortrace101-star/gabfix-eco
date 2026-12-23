import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json is the personal-account app and is returned untouched unless
 * APP_VARIANT=org. The org variant overrides only the fields that identify the
 * app to Google Play, EAS and Firebase, so the two apps never collide.
 */
const IS_ORG = process.env.APP_VARIANT === 'org';

// Google Maps SDK key for Android. Read from the environment so the key is never
// committed. Empty means the native map components stay disabled and the app
// falls back to the schematic map.
const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? '';

const withMapsKey = (cfg: ExpoConfig): ExpoConfig => ({
  ...cfg,
  android: {
    ...cfg.android,
    config: {
      ...(cfg.android?.config ?? {}),
      googleMaps: { apiKey: GOOGLE_MAPS_API_KEY },
    },
  },
});

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  if (!IS_ORG) return withMapsKey(base);

  return withMapsKey({
    ...base,
    slug: 'gabfix-org-app',
    // owner: '<ORG_EXPO_OWNER>', // remove this line if the same Expo account owns both projects
    version: base.version, // keep in step with the personal app unless you decide otherwise
    ios: {
      ...base.ios,
      bundleIdentifier: 'com.manuelprhyme.gabfixorgapp',
    },
    android: {
      ...base.android,
      package: 'com.manuelprhyme.gabfixorgapp',
      googleServicesFile: './google-services.org.json',
      versionCode: 1, // new Play app starts its own counter
    },
    extra: {
      ...base.extra,
      eas: { projectId: 'b958c9bf-227a-442f-9c4b-273115ea676b' },
    },
  } as ExpoConfig);
};
