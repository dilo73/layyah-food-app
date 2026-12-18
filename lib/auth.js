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
//   4. Set PHONE_AUTH_ENABLED = true below and rebuild the APK.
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

// Flip to true ONLY after Phone sign-in is enabled in the console and the
// Android app + SHA fingerprints are registered (steps above).
export const PHONE_AUTH_ENABLED = false;

export const FIREBASE_CONNECTED = !!FIREBASE_CONFIG;

let pendingDemoCode = null;
let pendingPhone = null;

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// Sends an OTP to the phone number.
// Returns { mode: 'firebase' | 'demo', demoCode?: string }
export async function sendOtp(phone) {
  if (PHONE_AUTH_ENABLED) {
    // Real Firebase Phone Auth. The reCAPTCHA verifier is created by the
    // FirebaseRecaptchaVerifierModal rendered in App.js and stored on
    // global.__recaptchaVerifier.
    const { getFirebaseAuth } = await import('./firebase');
    const { signInWithPhoneNumber } = await import('firebase/auth');
    const auth = getFirebaseAuth();
    const confirmation = await signInWithPhoneNumber(
      auth,
      phone,
      global.__recaptchaVerifier
    );
    global.__otpConfirmation = confirmation;
    return { mode: 'firebase' };
  }
  // Demo fallback: generate the code locally and show it on screen.
  pendingPhone = phone;
  pendingDemoCode = makeCode();
  return { mode: 'demo', demoCode: pendingDemoCode };
}

// Verifies the OTP. Returns true on success.
export async function verifyOtp(phone, code) {
  if (PHONE_AUTH_ENABLED) {
    const confirmation = global.__otpConfirmation;
    if (!confirmation) return false;
    try {
      await confirmation.confirm(code);
      global.__otpConfirmation = null;
      return true;
    } catch (e) {
      return false;
    }
  }
  return phone === pendingPhone && code === pendingDemoCode;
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
