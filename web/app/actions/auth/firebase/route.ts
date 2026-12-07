/**
 * Firebase Authentication Exchange Route
 *
 * Forwards a client-obtained ID token to the API, which verifies it and decides.
 *
 * **It used to forward the email instead.** The client already calls
 * `user.getIdToken()` and sends `idToken` in the body (web/app/lib/firebase.ts), and
 * this route ignored it, read `body.email`, and posted that — so the API authenticated
 * whatever address a caller typed. An email is a username, not a credential. The token
 * was right there and was dropped on the floor.
 *
 * This route verifies nothing itself and must not: a browser-side check proves nothing
 * to a server, and the API is reachable directly. It carries the token; the API decides.
 */
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { isCrossSite, refuse } from "../../../lib/guard";

const API_ORIGIN = process.env.ORDIN_API_ORIGIN ?? "http://127.0.0.1:8000";
const SESSION_COOKIE = "ordin_session";
const EIGHT_HOURS = 8 * 60 * 60;

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();

  try {
    const body = await request.json();
    const idToken = body?.idToken;
    if (!idToken || typeof idToken !== "string") {
      return NextResponse.json(
        { ok: false, error: "No identity token was supplied by the provider." },
        { status: 400 }
      );
    }

    // The token and only the token. Sending the email alongside it would leave the
    // same hole available to anyone who posted here directly.
    const upstream = await fetch(`${API_ORIGIN}/auth/firebase`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id_token: idToken }),
      cache: "no-store",
    });

    if (!upstream.ok) {
      // 503 is the deployment's problem, not the user's, and telling them their
      // credentials were refused would send them to reset a password that is fine.
      const error =
        upstream.status === 503
          ? "Single sign-on is not configured on this deployment. Sign in with your email and password."
          : "Authentication refused by departmental authority.";
      return NextResponse.json({ ok: false, error }, { status: upstream.status });
    }

    const issued = upstream.headers.getSetCookie?.() ?? [];
    const token = issued
      .map((c) => /(?:^|;\s*)ordin_session=([^;]+)/.exec(c)?.[1])
      .find(Boolean);

    if (token) {
      (await cookies()).set(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: EIGHT_HOURS,
        path: "/",
      });
    }

    const upstreamData = await upstream.json().catch(() => ({}));
    const target = upstreamData?.placed ? "/" : "/awaiting-placement";
    return NextResponse.json({ ok: true, redirect: target });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Internal error" }, { status: 500 });
  }
}
