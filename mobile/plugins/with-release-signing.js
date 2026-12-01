// Config plugin: firma di release per le build Android fatte su GitHub Actions.
//
// - Se la variabile ANDROID_KEYSTORE_PATH è presente al momento della build Gradle,
//   l'APK di release viene firmato con quel keystore (ANDROID_KEYSTORE_PASSWORD,
//   ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD). Altrimenti resta la configurazione di
//   default, quindi le build EAS e quelle locali non cambiano.
// - Se ANDROID_VERSION_CODE è presente durante `expo prebuild`, imposta il versionCode:
//   Android aggiorna un'app solo se il nuovo versionCode è maggiore o uguale.

const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }`;

const MARKER = 'ANDROID_KEYSTORE_PATH';

function addReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;

  // 1. Aggiunge signingConfigs.release subito dopo l'apertura di signingConfigs
  const withConfig = gradle.replace(/signingConfigs\s*\{/, (m) => `${m}${RELEASE_SIGNING}`);
  if (withConfig === gradle) throw new Error('with-release-signing: blocco signingConfigs non trovato in app/build.gradle');

  // 2. Nel buildType release usa la firma di release quando il keystore è disponibile
  const releaseBlock = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
  const result = withConfig.replace(
    releaseBlock,
    `$1signingConfig System.getenv("${MARKER}") ? signingConfigs.release : signingConfigs.debug`,
  );
  if (result === withConfig) throw new Error('with-release-signing: signingConfig del buildType release non trovato');
  return result;
}

module.exports = function withReleaseSigning(config) {
  const versionCode = process.env.ANDROID_VERSION_CODE;
  if (versionCode) {
    config.android = { ...config.android, versionCode: Number(versionCode) };
  }
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = addReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.addReleaseSigning = addReleaseSigning;
