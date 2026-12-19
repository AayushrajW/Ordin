import type { Metadata } from "next";
import { cookies } from "next/headers";
// Bundled fonts (ADR 0044): the files ship inside the app and are served by Ordin itself.
// Never `next/font/google`, which fetches from Google's CDN and would break an offline
// deployment (invariant 11).
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/fraunces/index.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import "./globals.css";
import { htmlLang, parseLanguage } from "./lib/i18n";
import { txIn } from "./lib/tr";
import { LanguageProvider } from "./lib/trClient";
export async function generateMetadata(): Promise<Metadata> {
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  return {
    title: txIn("Ordin · Evidence registry", lang),
    description: txIn("Case-centric evidence intelligence for Indian police, prosecution, forensic laboratories and courts", lang),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // The page's language follows the reader's choice (ADR 0045): "mr" for Marathi alone,
  // "hi" for Hindi alone, otherwise English (regional lines beneath carry their own lang).
  const lang = parseLanguage((await cookies()).get("ordin_lang")?.value);
  return (
    <html lang={htmlLang(lang)}>
      <body className="min-h-screen bg-paper font-sans text-ink-900 antialiased">
        <LanguageProvider lang={lang}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
