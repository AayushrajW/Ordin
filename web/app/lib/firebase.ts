/**
 * Firebase Authentication Client Integration for Ordin
 *
 * Provides Firebase Authentication (Google Sign-In, Email/Password)
 * and bridges securely to Ordin session management.
 */
import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type UserCredential,
} from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getDatabase, ref, onValue, set, push } from "firebase/database";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
};

export const isFirebaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
);

// Singleton Firebase initialization (only if credentials provided)
export const app = isFirebaseConfigured
  ? (getApps().length > 0 ? getApp() : initializeApp(firebaseConfig))
  : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const rtdb = app ? getDatabase(app) : null;
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
  prompt: "select_account",
});

/**
 * Sign in using Firebase Google Auth popup.
 * Authenticates with real Google account and exchanges verified credentials with Ordin session route.
 */
export async function signInWithGoogle(): Promise<{ ok: boolean; user?: any; error?: string; redirect?: string }> {
  if (!auth) {
    return {
      ok: false,
      error: "Firebase Google SSO is not configured. Please sign in below using your Departmental Email & Password.",
    };
  }
  try {
    const result: UserCredential = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    if (!user || !user.email) {
      return { ok: false, error: "No authenticated Google account returned from popup." };
    }

    const email = user.email;
    const displayName = user.displayName || user.email.split("@")[0] || "Officer";
    const uid = user.uid;
    const idToken = await user.getIdToken();

    // Exchange verified Google user with Ordin session route
    const res = await fetch("/actions/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        displayName,
        uid,
        idToken,
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data?.error || "Departmental server refused authentication." };
    }

    const data = await res.json().catch(() => ({}));
    return { ok: true, user: { email, displayName, uid }, redirect: data?.redirect || "/" };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (msg.includes("popup-closed-by-user") || msg.includes("cancelled-popup-request")) {
      return { ok: false, error: "Sign-in popup was cancelled." };
    }
    if (
      msg.includes("internal-error") ||
      msg.includes("api-key-not-valid") ||
      msg.includes("invalid-api-key") ||
      msg.includes("configuration-not-found")
    ) {
      return {
        ok: false,
        error:
          "Firebase Google SSO requires active Google Cloud/Firebase credentials in NEXT_PUBLIC_FIREBASE_API_KEY. Please sign in below using your Departmental Email & Password.",
      };
    }
    return { ok: false, error: msg };
  }
}

/**
 * Sign in with Firebase Email / Password.
 */
export async function signInWithFirebaseEmail(
  email: string,
  pass: string
): Promise<{ ok: boolean; user?: any; error?: string; redirect?: string }> {
  if (!auth) {
    return { ok: false, error: "Firebase authentication is not configured in this environment." };
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email, pass);
    if (!cred?.user || !cred.user.email) {
      return { ok: false, error: "Firebase email authentication failed." };
    }

    const idToken = await cred.user.getIdToken();
    const uid = cred.user.uid;
    const displayName = cred.user.displayName || email.split("@")[0];

    const res = await fetch("/actions/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cred.user.email,
        displayName,
        uid,
        idToken,
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data?.error || "Failed to establish Ordin government session." };
    }

    const data = await res.json().catch(() => ({}));
    return { ok: true, user: { email: cred.user.email, displayName, uid }, redirect: data?.redirect || "/" };
  } catch (err: any) {
    const msg = err?.message || String(err);
    return { ok: false, error: msg };
  }
}

export async function signOutFirebase(): Promise<void> {
  if (!auth) return;
  try {
    await fbSignOut(auth);
  } catch (err) {
    console.warn("Firebase signout error:", err);
  }
}

/**
 * Subscribe to real-time events for a case docket.
 */
export function subscribeToRealtimeActivities(
  caseId: string,
  callback: (activities: any[]) => void
): () => void {
  if (!rtdb) return () => {};
  try {
    const activityRef = ref(rtdb, `cases/${caseId}/activities`);
    return onValue(activityRef, (snapshot) => {
      const val = snapshot.val();
      if (val) {
        const list = Object.values(val);
        callback(list);
      }
    });
  } catch (e) {
    console.warn("Realtime DB subscription notice:", e);
    return () => {};
  }
}

/**
 * Push an activity or OCR event to the real-time database.
 */
export async function pushRealtimeActivity(caseId: string, activity: any): Promise<void> {
  if (!rtdb) return;
  try {
    const activityRef = ref(rtdb, `cases/${caseId}/activities`);
    const newRef = push(activityRef);
    await set(newRef, {
      ...activity,
      timestamp: Date.now(),
    });
  } catch (e) {
    console.warn("Failed to push realtime activity:", e);
  }
}
