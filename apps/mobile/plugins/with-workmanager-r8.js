const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('@expo/config-plugins');

const WORKMANAGER_RULES = [
  // WorkManager and Room instantiate these classes reflectively at process startup.
  '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
  '-keep class * extends androidx.work.InputMerger { <init>(); }',
].join('\n');

module.exports = function withWorkManagerR8(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const rulesPath = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      const existing = fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath, 'utf8') : '';
      const missingRules = WORKMANAGER_RULES.split('\n').filter((rule) => !existing.includes(rule));

      if (missingRules.length > 0) {
        fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
        fs.appendFileSync(rulesPath, `${existing.endsWith('\n') || existing.length === 0 ? '' : '\n'}${missingRules.join('\n')}\n`);
      }

      return config;
    },
  ]);
};
