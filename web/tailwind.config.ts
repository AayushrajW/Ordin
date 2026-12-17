import type { Config } from "tailwindcss";

/**
 * Ordin's design tokens — premium, and every colour chosen for what it signals.
 *
 *   ink     midnight indigo  - authority, trust, stability: the chrome and the type
 *   accent  saffron          - energy and "act here": primary actions only. Indian in
 *                              register without being a flag; warm against the indigo
 *   paper   warm ivory       - the calm of paper rather than the chill of a screen
 *   status  emerald / amber / crimson / sky - verified, needs attention, refused,
 *                              information. Crimson is kept well apart from saffron so an
 *                              action never reads as a refusal.
 *   areas   each part of the product has its own hue, so a person always knows where
 *           they are: cases indigo, documents sky, review violet, Malkhana amber,
 *           laboratory teal, court purple, audit emerald, alerts rose (Tailwind's own
 *           palettes, used for tiles and icons only).
 *
 * Fonts are bundled with the app (ADR 0044) - Inter for text, Fraunces for headlines -
 * and served by Ordin itself: never a font CDN, so the offline deployment still works
 * (invariant 11). System fonts are the fallback.
 */
export default {
  content: ["./app/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Midnight indigo. 400 and darker meet AA (4.5:1) on white and on ivory for body
        // text; 300 is for borders and dark backgrounds only.
        ink: {
          950: "#0A0C29",
          900: "#12163F",
          850: "#181D4F",
          800: "#1F255F",
          700: "#2A3175",
          600: "#3B428C",
          500: "#4E5480",
          400: "#5F6488",
          300: "#A3A6C2",
          200: "#CED0E1",
          100: "#EAEBF4",
        },
        // Warm ivory.
        paper: {
          DEFAULT: "#FAF7F2",
          50: "#FFFFFF",
          100: "#FDFBF8",
          200: "#F4EFE7",
          300: "#E9E2D6",
          400: "#D7CDBD",
          600: "#A79B87",
        },
        // Saffron. White text sits on 600 and darker (AA); 500 is for fills and icons.
        accent: {
          50: "#FFF5EE",
          100: "#FFE6D3",
          200: "#FFC9A1",
          300: "#FFA568",
          400: "#F9853B",
          500: "#EF6A1E",
          600: "#C94D10",
          700: "#A33E0D",
          800: "#7C2F0B",
          900: "#542008",
        },
        verified: {
          50: "#ECF8F2", 100: "#CDEEDE", 200: "#A0DDC1", 300: "#68C59E", 400: "#33A97B",
          500: "#14895F", 600: "#0E704D", 700: "#0B5A3E", 800: "#084530", 900: "#053222",
        },
        caution: {
          50: "#FEF7E6", 100: "#FCEBC0", 200: "#F8D689", 300: "#F0BB4F", 400: "#E2A026",
          500: "#C98510", 600: "#A2690B", 700: "#7A4F08", 800: "#5C3B06", 900: "#3F2804",
        },
        danger: {
          50: "#FDEEF0", 100: "#F9D3D9", 200: "#F2A9B4", 300: "#E77A8A", 400: "#D94C63",
          500: "#C2283F", 600: "#A31D33", 700: "#821629", 800: "#62111F", 900: "#450C16",
        },
        signal: {
          50: "#ECF6FD", 100: "#D2EAFA", 200: "#A8D4F4", 300: "#73B8EB", 400: "#3E98DE",
          500: "#1E7DC8", 600: "#1765A6", 700: "#134F83", 800: "#0F3C63", 900: "#0A2945",
        },
      },
      fontFamily: {
        sans: [
          '"Inter Variable"', '"Segoe UI Variable Text"', '"Segoe UI"', "system-ui",
          "-apple-system", "Arial", '"Nirmala UI"', '"Noto Sans Devanagari"', "sans-serif",
        ],
        display: [
          '"Fraunces Variable"', '"Iowan Old Style"', "Georgia", "Cambria", '"Nirmala UI"', "serif",
        ],
        serif: ['"Fraunces Variable"', '"Iowan Old Style"', "Georgia", "Cambria", "serif"],
        mono: ['"Cascadia Code"', '"Cascadia Mono"', "ui-monospace", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(18,22,63,0.04), 0 6px 20px -10px rgba(18,22,63,0.12)",
        lift: "0 2px 6px rgba(18,22,63,0.06), 0 22px 44px -20px rgba(18,22,63,0.30)",
        page: "0 2px 4px rgba(18,22,63,0.10), 0 30px 60px -24px rgba(18,22,63,0.40)",
        seal: "0 1px 2px rgba(201,77,16,0.18), 0 6px 16px -6px rgba(239,106,30,0.45)",
        glow: "0 0 0 1px rgba(255,255,255,0.06), 0 20px 50px -20px rgba(10,12,41,0.8)",
      },
      borderRadius: { xl: "0.9rem", "2xl": "1.25rem", "3xl": "1.75rem" },
      letterSpacing: { eyebrow: "0.14em" },
      keyframes: {
        // Starts partly visible: from opacity 0, a paused animation (background tab, a
        // browser saving power) left titles and cards invisible or washed out.
        rise: { "0%": { opacity: "0.6", transform: "translateY(4px)" }, "100%": { opacity: "1", transform: "none" } },
        pulseRing: { "0%": { boxShadow: "0 0 0 0 rgba(239,106,30,0.45)" }, "100%": { boxShadow: "0 0 0 10px rgba(239,106,30,0)" } },
        sweep: { "0%": { opacity: "0.2" }, "50%": { opacity: "0.55" }, "100%": { opacity: "0.2" } },
      },
      animation: {
        rise: "rise 380ms cubic-bezier(0.2, 0.7, 0.2, 1) both",
        "pulse-ring": "pulseRing 1.6s ease-out infinite",
        sweep: "sweep 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
