"use client";

import { parseLanguage } from "./lib/i18n";
import { sayIn } from "./lib/trClient";

/**
 * The last boundary: a failure in the root layout itself, which `error.tsx` sits inside
 * and therefore cannot catch.
 *
 * It has to render its own `<html>` and `<body>` because the layout that normally
 * provides them is the thing that failed, and it cannot import `globals.css` through a
 * layout that is not running — so the few styles it needs are inline. This screen should
 * never be seen; it exists so that when it is, it is still a page and not a blank
 * document.
 *
 * Same rule as `error.tsx`: the digest, never the message.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // The palette of tailwind.config.ts, inlined: ivory canvas, midnight indigo type,
  // a saffron action (white on accent-600 meets AA).
  // The layout is what failed, so nothing above this can say which language was chosen.
  const chosen = typeof document === "undefined" ? null : /(?:^|; )ordin_lang=([^;]*)/.exec(document.cookie)?.[1];
  const tx = (en: string, ...parts: unknown[]) => sayIn(parseLanguage(chosen), en, parts);
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "radial-gradient(60% 50% at 0% 0%, #EAEBF4 0%, transparent 70%), radial-gradient(50% 50% at 100% 100%, #FFE6D3 0%, transparent 70%), #FAF7F2",
          color: "#12163F",
          fontFamily: '"Inter Variable", "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif',
          padding: "1.5rem",
        }}
      >
        <main
          style={{
            maxWidth: "32rem",
            width: "100%",
            textAlign: "center",
            background: "#FFFFFF",
            border: "1px solid #E9E2D6",
            borderRadius: "1.75rem",
            overflow: "hidden",
            boxShadow: "0 2px 6px rgba(18,22,63,0.06), 0 22px 44px -20px rgba(18,22,63,0.30)",
          }}
        >
          <div
            aria-hidden
            style={{
              height: "0.5rem",
              background: "linear-gradient(135deg, #12163F 0%, #1F255F 55%, #2A3175 100%)",
            }}
          />
          <div style={{ padding: "2.5rem 2rem" }}>
            <p
              style={{
                margin: 0,
                fontFamily: '"Cascadia Code", ui-monospace, Consolas, monospace',
                fontSize: "0.7rem",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "#C94D10",
              }}
            >
              {tx("Application error")}
            </p>
            <h1
              style={{
                fontFamily: '"Fraunces Variable", "Iowan Old Style", Georgia, Cambria, serif',
                fontSize: "1.75rem",
                fontWeight: 600,
                margin: "0.5rem 0 0",
                lineHeight: 1.15,
                letterSpacing: "-0.02em",
              }}
            >
              {tx("Ordin could not start this page")}
            </h1>
            <p style={{ marginTop: "0.9rem", fontSize: "0.875rem", lineHeight: 1.6, color: "#4E5480" }}>
              {tx("The application shell itself failed. Nothing was written and no record was changed. The cause is in the server log.")}
            </p>
            {error.digest && (
              <p
                style={{
                  marginTop: "1rem",
                  fontFamily: '"Cascadia Code", ui-monospace, Consolas, monospace',
                  fontSize: "0.75rem",
                  color: "#4E5480",
                  background: "#F4EFE7",
                  borderLeft: "4px solid #2A3175",
                  borderRadius: "0.75rem",
                  padding: "0.5rem 0.75rem",
                  textAlign: "left",
                }}
              >
                {tx("reference {0}", error.digest)}
              </p>
            )}
            <button
              type="button"
              onClick={reset}
              style={{
                marginTop: "1.5rem",
                cursor: "pointer",
                borderRadius: "0.9rem",
                border: 0,
                background: "linear-gradient(to bottom, #C94D10, #A33E0D)",
                boxShadow: "0 1px 2px rgba(201,77,16,0.18), 0 6px 16px -6px rgba(239,106,30,0.45)",
                color: "#fff",
                padding: "0.65rem 1.4rem",
                fontSize: "0.875rem",
                fontWeight: 600,
              }}
            >
              {tx("Try again")}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
