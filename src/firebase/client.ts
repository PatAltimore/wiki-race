import { firebaseConfig, isFirebaseConfigured } from "./config";

export interface Backend {
  uid: string;
  db: import("firebase/firestore").Firestore;
  fs: typeof import("firebase/firestore");
}

let backend: Promise<Backend> | undefined;

/** Lazy-load Firebase, sign in anonymously, and return Firestore. Cached after the first call. */
export function getBackend(): Promise<Backend> {
  if (!isFirebaseConfigured()) {
    return Promise.reject(new Error("Firebase is not configured yet. See README / .env.example."));
  }
  backend ??= (async () => {
    const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([
      import("firebase/app"),
      import("firebase/auth"),
      import("firebase/firestore"),
    ]);
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    await auth.authStateReady();
    const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
    return { uid: user.uid, db: fs.getFirestore(app), fs };
  })().catch((e) => {
    backend = undefined; // allow retry
    throw e;
  });
  return backend;
}
