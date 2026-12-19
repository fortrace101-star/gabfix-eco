import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json is the personal-account app and is returned untouched unless
 * APP_VARIANT=org. The org variant overrides only the fields that identify the
 * app to Google Play, EAS and Firebase, so the two apps never collide.
 */
const IS_ORG = process.env.APP_VARIANT === 'org';

export default ({ config }: ConfigContext): ExpoConfig => {
  if (!IS_ORG) return config as ExpoConfig;

  return {
    ...config,
    slug: 'gabfix-org-app',
    // owner: '<ORG_EXPO_OWNER>', // remove this line if the same Expo account owns both projects
    version: config.version, // keep in step with the personal app unless you decide otherwise
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.manuelprhyme.gabfixorgapp',
    },
    android: {
      ...config.android,
      package: 'com.manuelprhyme.gabfixorgapp',
      googleServicesFile: './google-services.org.json',
      versionCode: 1, // new Play app starts its own counter
    },
    extra: {
      ...config.extra,
      eas: { projectId: 'b958c9bf-227a-442f-9c4b-273115ea676b' },
    },
  } as ExpoConfig;
};
