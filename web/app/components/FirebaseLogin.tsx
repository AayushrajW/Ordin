"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithGoogle } from "../lib/firebase";
import { IconGoogle } from "./icons";

/** True only when the user has supplied real Firebase credentials via env vars. */
const FIREBASE_CONFIGURED = Boolean(
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
);

export default function FirebaseLogin() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If Firebase is not configured, render nothing — the password form below is enough.
  if (!FIREBASE_CONFIGURED) return null;

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await signInWithGoogle();
      if (res.ok) {
        router.push(res.redirect || "/");
        router.refresh();
      } else {
        setError(res.error || "Google sign-in could not be completed.");
      }
    } catch (err: any) {
      setError(err?.message || "Authentication error.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <div className="rounded-lg bg-danger-50 px-3.5 py-2.5 text-xs text-danger-700 ring-1 ring-inset ring-danger-200">
          <p className="font-semibold">Notice:</p>
          <p className="mt-0.5">{error}</p>
        </div>
      )}

      {/* Primary Google Auth Button */}
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading}
        className="flex w-full items-center justify-center gap-3 rounded-lg border border-paper-300 bg-white px-4 py-2.5 text-xs font-semibold text-ink-800 shadow-sm transition hover:bg-paper-50 hover:border-ink-400 disabled:opacity-60"
      >
        <IconGoogle className="h-4 w-4 shrink-0" />
        <span>{loading ? "Authenticating with Google..." : "Sign in with Google (Firebase SSO)"}</span>
      </button>

      <div className="relative my-4 flex items-center justify-center">
        <div className="w-full border-t border-paper-300" />
        <span className="absolute bg-paper-100 px-2.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-400">
          or departmental password
        </span>
      </div>
    </div>
  );
}
