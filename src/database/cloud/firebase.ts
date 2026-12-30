import { initializeApp, getApps } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(
  config.apiKey && config.authDomain && config.projectId && config.appId,
);

// Safety guard: prevent accidental environment mixing where staging connects to production Firebase
if (
  import.meta.env.MODE === "staging" &&
  config.projectId === "smart-medical-store-33f28"
) {
  throw new Error(
    "ENVIRONMENT MISCONFIGURATION: Staging build cannot connect to the production Firebase project (smart-medical-store-33f28). Use a dedicated staging project.",
  );
}

const app = firebaseConfigured ? (getApps()[0] ?? initializeApp(config)) : null;
export const auth = app ? getAuth(app) : null;

function createFirestore(): Firestore | null {
  if (!app) return null;

  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch (error) {
    console.warn(
      "Persistent Firestore cache unavailable, falling back to default Firestore:",
      error,
    );
    return getFirestore(app);
  }
}

export const firestore = createFirestore();

const globalForEmulator = globalThis as typeof globalThis & {
  __smsFirebaseEmulatorsConnected?: boolean;
};

if (
  import.meta.env.DEV &&
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true" &&
  auth &&
  firestore &&
  !globalForEmulator.__smsFirebaseEmulatorsConnected
) {
  const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || "127.0.0.1";
  const authPort = Number(import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_PORT || 9099);
  const firestorePort = Number(
    import.meta.env.VITE_FIREBASE_FIRESTORE_EMULATOR_PORT || 8080,
  );

  connectAuthEmulator(auth, `http://${host}:${authPort}`, {
    disableWarnings: true,
  });
  connectFirestoreEmulator(firestore, host, firestorePort);
  globalForEmulator.__smsFirebaseEmulatorsConnected = true;
}
