// ─────────────────────────────────────────────────────────────────────────────
// Layyah Food Delivery — phone OTP auth
//
// Firebase project: app33-e5f16 (Umair's existing project, shared with
// Dilo Chat). The config below is that project's public web config.
//
// REAL SMS OTP — what Umair must do once in the Firebase console:
//   1. console.firebase.google.com → project app33-e5f16
//   2. Authentication → Sign-in method → Phone → Enable
//   3. Project settings → Your apps → Add app → Android
//      package name: com.layyah.fooddelivery
//      Add the SHA-1 and SHA-256 fingerprints printed in the GitHub
//      release notes / fingerprints.txt of the APK build.
//   4. Download google-services.json and place it in the project root
//      (next to package.json). app.config.js then automatically adds
//      the @react-native-firebase/app plugin + googleServicesFile.
//   5. Set PHONE_AUTH_ENABLED = true below and rebuild the APK.
//
// Real SMS uses @react-native-firebase/auth (native phone auth, no
// reCAPTCHA modal needed). The native module is required lazily inside
// try/catch, so demo mode never touches it and never crashes.
//
// Until then the app uses DEMO OTP: a 6-digit code is generated on the
// phone and shown on screen (clearly labelled) so the full flow can be
// tested. No real SMS is sent in demo mode.
// ─────────────────────────────────────────────────────────────────────────────

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBzzRYNLjKQKhnI5OXe4UC6lKlMY0nWWsM',
  authDomain: 'app33-e5f16.firebaseapp.com',
  projectId: 'app33-e5f16',
  storageBucket: 'app33-e5f16.firebasestorage.app',
  messagingSenderId: '32543902431',
  appId: '1:32543902431:web:c79f7cd261bc15a999776a',
};

// Flip to true ONLY after Phone sign-in is enabled in the console, the
// Android app + SHA fingerprints are registered, and google-services.json
// is in the project root (steps above).
export const PHONE_AUTH_ENABLED = false;

export const FIREBASE_CONNECTED = !!FIREBASE_CONFIG;

let pendingDemoCode = null;
let pendingPhone = null;
let rnAuthFn = null;
let firebaseSession = null; // { uid, phone } after a successful real OTP

// Lazily load React Native Firebase Auth. Returns null when the native
// module is unavailable (e.g. demo builds without google-services.json).
function loadRnAuth() {
  if (rnAuthFn) return rnAuthFn;
  try {
    rnAuthFn = require('@react-native-firebase/auth').default;
  } catch (e) {
    rnAuthFn = null;
  }
  return rnAuthFn;
}

/** Firebase session ({uid, phone}) after real OTP success, else null. */
export function getFirebaseSession() {
  return firebaseSession;
}

// Sends an OTP to the phone number (E.164, e.g. +923001234567).
// Returns { mode: 'firebase' | 'demo', demoCode?: string }
export async function sendOtp(phone) {
  if (PHONE_AUTH_ENABLED) {
    const auth = loadRnAuth();
    if (!auth) {
      throw new Error(
        'Phone sign-in is not available in this build yet. Please update the app.'
      );
    }
    const confirmation = await auth().signInWithPhoneNumber(phone);
    global.__otpConfirmation = confirmation;
    return { mode: 'firebase' };
  }
  // Demo fallback: generate the code locally and show it on screen.
  pendingPhone = phone;
  pendingDemoCode = makeCode();
  return { mode: 'demo', demoCode: pendingDemoCode };
}

// Verifies the OTP.
// Demo mode: returns true on success.
// Real mode: returns { ok: true, uid, phone } on success.
// Returns false on a wrong/expired code.
export async function verifyOtp(phone, code) {
  if (PHONE_AUTH_ENABLED) {
    const confirmation = global.__otpConfirmation;
    if (!confirmation) return false;
    try {
      const credential = await confirmation.confirm(code);
      global.__otpConfirmation = null;
      const user = credential && credential.user;
      firebaseSession = user
        ? { uid: user.uid, phone: user.phoneNumber || phone }
        : { uid: null, phone };
      return { ok: true, uid: firebaseSession.uid, phone: firebaseSession.phone };
    } catch (e) {
      return false;
    }
  }
  return phone === pendingPhone && code === pendingDemoCode;
}

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function normalizePhone(raw) {
  let p = String(raw || '').replace(/[\s-]/g, '');
  if (p.startsWith('0')) p = '+92' + p.slice(1);
  if (p.startsWith('92')) p = '+' + p;
  return p;
}

export function isValidPkMobile(raw) {
  const p = normalizePhone(raw);
  return /^\+923\d{9}$/.test(p);
}
