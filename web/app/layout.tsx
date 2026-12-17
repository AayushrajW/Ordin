import type { Metadata } from "next";
// Bundled fonts (ADR 0044): the files ship inside the app and are served by Ordin itself.
// Never `next/font/google`, which fetches from Google's CDN and would break an offline
// deployment (invariant 11).
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/fraunces/index.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "Ordin · Evidence registry",
  description: "Case-centric evidence intelligence for Indian police, prosecution, forensic laboratories and courts",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-paper font-sans text-ink-900 antialiased">
        {children}
      </body>
    </html>
  );
}
