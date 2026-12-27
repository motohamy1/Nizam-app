const fs = require('fs');
const path = require('path');
const appJson = require('./app.json');

module.exports = () => {
  const config = appJson.expo;
  const envPath = process.env.GOOGLE_SERVICES_JSON;
  const localPath = path.resolve(__dirname, 'google-services.json');
  const googleServicesFile = envPath || (fs.existsSync(localPath) ? './google-services.json' : undefined);

  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
