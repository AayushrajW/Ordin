/**
 * User Settings Action Handler
 *
 * Saves preferences such as legal terminology language mode ("en", "hi", "bilingual")
 * in persistent cookies for seamless application personalization.
 */
import { cookies } from "next/headers";
import { isCrossSite, refuse } from "../../lib/guard";

export async function POST(request: Request) {
  if (isCrossSite(request)) return refuse();

  const form = await request.formData();
  const lang = String(form.get("lang") ?? "en");
  const next = String(form.get("next") ?? "/settings");

  const validLang = ["en", "hi", "bilingual"].includes(lang) ? lang : "en";

  (await cookies()).set("ordin_lang", validLang, {
    httpOnly: false, // Accessible to client scripts if needed
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 365 * 24 * 60 * 60, // 1 year
    path: "/",
  });

  const sep = next.includes("?") ? "&" : "?";
  return new Response(null, {
    status: 303,
    headers: { Location: `${next}${sep}saved=1` },
  });
}
