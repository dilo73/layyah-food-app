// Dynamic Expo config.
//
// Base config lives in app.json. The React Native Firebase native setup
// (plugin + googleServicesFile) is added ONLY when ./google-services.json
// exists in the project root, so CI prebuild keeps working in demo-OTP
// mode while that file is absent.
//
// To enable real SMS OTP: download google-services.json from the Firebase
// console (project app33-e5f16 → Android app com.layyah.fooddelivery),
// place it next to this file, set PHONE_AUTH_ENABLED=true in lib/auth.js,
// and rebuild.
const fs = require('fs');
const base = require('./app.json').expo;

module.exports = () => {
  const config = { ...base };
  config.android = { ...(base.android || {}), versionCode: 2 };
  if (fs.existsSync('./google-services.json')) {
    config.android = {
      ...config.android,
      googleServicesFile: './google-services.json',
    };
    config.plugins = [...(base.plugins || []), '@react-native-firebase/app'];
  }
  return config;
};
