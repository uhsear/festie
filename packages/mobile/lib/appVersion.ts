import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

const version = Constants.expoConfig?.version;

/** The app version, with the first part of the OTA update id when one runs. Null when the build has no version. */
export const APP_VERSION_TEXT = version
  ? Updates.updateId && !Updates.isEmbeddedLaunch
    ? `v${version} · update ${Updates.updateId.slice(0, 8)}`
    : `v${version}`
  : null;
