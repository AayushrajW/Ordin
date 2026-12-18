/**
 * Saves the interface language (ADR 0045): one of the five choices in lib/i18n.ts,
 * and nothing else - an unknown value is stored as English, never echoed back.
 */
import { cookies } from "next/headers";
import { isCrossSite, refuse } from "../../lib/guard";
import { LANGUAGES, isLanguage } from "../../lib/i18n";

/**
 * Only a path on this site: `next` arrives from a form, so it is not trusted to name a host.
 * Resolved the way a browser would - so "/\tevil", "/\\evil" and "//evil" cannot pass as paths -
 * and refused outright if it carries any control character, which would also break the header.
 */
function safeNext(raw: string, requestUrl: string): string {
  if (!raw.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(raw)) return "/settings";
  try {
    const base = new URL(requestUrl);
    const target = new URL(raw, base);
    return target.origin === base.origin ? `${target.pathname}${target.search}${target.hash}` : "/settings";
  } catch {
    return "/settings";
  }
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();

  const form = await request.formData();
  const lang = String(form.get("lang") ?? "en");
  const next = safeNext(String(form.get("next") ?? "/settings"), request.url);

  // Validated against the declared list (LANGUAGES), so the cookie only ever holds one of them.
  const validLang = isLanguage(lang) ? lang : LANGUAGES[0].value;

  (await cookies()).set("ordin_lang", validLang, {
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 365 * 24 * 60 * 60,
    path: "/",
  });

  const sep = next.includes("?") ? "&" : "?";
  return new Response(null, {
    status: 303,
    headers: { Location: `${next}${sep}saved=1` },
  });
}
