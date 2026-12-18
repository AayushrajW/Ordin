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
export const metadata: Metadata = {
  title: "Ordin · Evidence registry",
  description: "Case-centric evidence intelligence for Indian police, prosecution, forensic laboratories and courts",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // The page's language follows the reader's choice (ADR 0045): "mr" for Marathi alone,
  // "hi" for Hindi alone, otherwise English (regional lines beneath carry their own lang).
  const jar = await cookies();
  return (
    <html lang={htmlLang(parseLanguage(jar.get("ordin_lang")?.value))}>
      <body className="min-h-screen bg-paper font-sans text-ink-900 antialiased">
        {children}
      </body>
    </html>
  );
}
