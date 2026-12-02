// Configurazione dinamica sopra app.json, per le notifiche push:
// - google-services.json (Firebase) si usa solo se c'è: senza, l'app si compila
//   lo stesso ma non riceve notifiche push. In GitHub Actions lo scrive il
//   workflow dal secret GOOGLE_SERVICES_JSON.
// - EAS_PROJECT_ID, se impostato, fornisce l'id del progetto Expo usato per il
//   token push (in alternativa lo aggiunge `npx eas init` in app.json).
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const googleServices = path.join(__dirname, 'google-services.json');
  const projectId = process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  return {
    ...config,
    android: {
      ...config.android,
      ...(fs.existsSync(googleServices) ? { googleServicesFile: './google-services.json' } : {}),
    },
    extra: {
      ...config.extra,
      ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}),
    },
  };
};
