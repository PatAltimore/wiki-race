/**
 * Firebase web config. These values are NOT secret (security comes from the
 * Firestore rules), but they are placeholders until you create a project.
 * Set them in a .env.local file (see .env.example) or as GitHub Actions variables.
 */
const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? "YOUR_API_KEY",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? "YOUR_PROJECT_ID",
  appId: env.VITE_FIREBASE_APP_ID ?? "YOUR_APP_ID",
};

export function isFirebaseConfigured(): boolean {
  return Object.values(firebaseConfig).every((v) => typeof v === "string" && v && !v.startsWith("YOUR_") && !v.includes("YOUR_PROJECT_ID"));
}
