// Expo config plugin: sign release builds with keystore/layyah-release.keystore
// when it exists (created + committed by the GitHub Actions workflow on first
// run, so the SHA-1/SHA-256 fingerprints stay stable for Firebase Phone Auth).
// Falls back to the default debug signing when the keystore is absent, so
// local `expo run:android` still works.
const { withAppBuildGradle } = require('@expo/config-plugins');

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (contents.includes('layyah-release.keystore')) return cfg;

    const signingBlock = `
        release {
            def ksFile = new File(rootProject.projectDir, "../keystore/layyah-release.keystore")
            if (ksFile.exists()) {
                storeFile ksFile
                storePassword System.getenv("KEYSTORE_PASSWORD") ?: "layyah123"
                keyAlias System.getenv("KEY_ALIAS") ?: "layyah"
                keyPassword System.getenv("KEY_PASSWORD") ?: "layyah123"
            }
        }`;

    // Insert the release signing config inside signingConfigs { ... }
    contents = contents.replace(
      /(signingConfigs\s*\{)/,
      `$1${signingBlock}`
    );

    // Point the release build type at it (template defaults to debug).
    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig signingConfigs.release'
    );

    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = withReleaseSigning;
