"use client";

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
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#F3F5F8",
          color: "#0E2340",
          fontFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif",
          padding: "1.5rem",
        }}
      >
        <main
          style={{
            maxWidth: "32rem",
            textAlign: "center",
            background: "#FFFFFF",
            border: "1px solid #DFE5EC",
            borderRadius: "0.75rem",
            padding: "2.5rem 2rem",
          }}
        >
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600, margin: 0, lineHeight: 1.25 }}>
            Ordin could not start this page
          </h1>
          <p style={{ marginTop: "0.75rem", fontSize: "0.875rem", lineHeight: 1.6, color: "#4A5E7A" }}>
            The application shell itself failed. Nothing was written and no record was
            changed. The cause is in the server log.
          </p>
          {error.digest && (
            <p
              style={{
                marginTop: "1rem",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: "0.75rem",
                color: "#4A5E7A",
                background: "#F7F9FB",
                border: "1px solid #DFE5EC",
                borderRadius: "0.5rem",
                padding: "0.5rem 0.75rem",
              }}
            >
              reference {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: "1.5rem",
              cursor: "pointer",
              borderRadius: "0.5rem",
              border: 0,
              background: "#0B5B80",
              color: "#fff",
              padding: "0.5rem 1.25rem",
              fontSize: "0.85rem",
              fontWeight: 600,
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
