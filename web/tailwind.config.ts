import type { Config } from "tailwindcss";

/**
 * Ordin's design tokens — a calm, institutional register.
 *
 * Light working surfaces in white and cool grey, deep navy for type and the top bar, and
 * one accent - a deep cerulean - for focus, the active place in the navigation and the
 * primary action. Colour beyond that is spent on meaning only: verified, needs
 * attention, refused, information.
 *
 * Fonts are system stacks only. A web-font CDN would be an external call on every page
 * (invariant 11). Segoe UI Variable and Cascadia ship with Windows 11; the fallbacks
 * carry the rest. Devanagari falls back to the platform's Nirmala UI / Noto.
 */
export default {
  content: ["./app/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Navy: type, the top bar. 400 and darker meet AA (4.5:1) on white and on paper
        // for body text; 300 is for borders and dark backgrounds only.
        ink: {
          950: "#081426",
          900: "#0E2340",
          850: "#132B4C",
          800: "#1A3458",
          700: "#26446D",
          600: "#3A5680",
          500: "#4A5E7A",
          400: "#5B6B84",
          300: "#9AA7BB",
          200: "#C6CFDC",
          100: "#E6EBF2",
        },
        // Cool neutrals: the page, cards, rules.
        paper: {
          DEFAULT: "#F3F5F8",
          50: "#FFFFFF",
          100: "#F7F9FB",
          200: "#EEF1F5",
          300: "#DFE5EC",
          400: "#C9D1DC",
          600: "#94A2B4",
        },
        // The one accent. Every shade the classes name is defined: Tailwind emits nothing
        // for a missing shade, silently.
        accent: {
          50: "#EAF4F8",
          100: "#D0E6F0",
          200: "#A6CEE2",
          300: "#73B1CF",
          400: "#3A8FB8",
          500: "#0F6E99",
          600: "#0B5B80",
          700: "#094A68",
          800: "#073951",
          900: "#04283A",
        },
        verified: {
          50: "#ECF7F2", 100: "#CFEBDF", 200: "#A6DAC4", 300: "#73C2A0", 400: "#3FA67E",
          500: "#1F8A63", 600: "#15724F", 700: "#0F5B3F", 800: "#0A4630", 900: "#063322",
        },
        caution: {
          50: "#FDF6E8", 100: "#F8E6BE", 200: "#F1D08C", 300: "#E5B055", 400: "#D2942E",
          500: "#C07A12", 600: "#9A5F0B", 700: "#744608", 800: "#593505", 900: "#3F2503",
        },
        danger: {
          50: "#FCEFED", 100: "#F6D3CE", 200: "#EDB0A7", 300: "#E0877A", 400: "#D2604F",
          500: "#C2412F", 600: "#A33322", 700: "#7E2517", 800: "#621C11", 900: "#46130B",
        },
        signal: {
          50: "#EEF1FD", 100: "#D7DEFA", 200: "#B6C2F5", 300: "#8D9EEC", 400: "#677BE2",
          500: "#4459D6", 600: "#3346B8", 700: "#263591", 800: "#1C2870", 900: "#141C50",
        },
      },
      fontFamily: {
        sans: [
          '"Segoe UI Variable Text"', '"Segoe UI Variable"', '"Segoe UI"', "system-ui",
          "-apple-system", "BlinkMacSystemFont", '"Helvetica Neue"', "Arial",
          '"Nirmala UI"', '"Noto Sans Devanagari"', "sans-serif",
        ],
        display: [
          '"Segoe UI Variable Display"', '"Segoe UI Variable"', '"Segoe UI"', "system-ui",
          "-apple-system", '"Nirmala UI"', "sans-serif",
        ],
        // One family throughout: `font-serif` resolves to the display face, so older
        // markup that asks for it gets the institutional sans rather than a book face.
        serif: [
          '"Segoe UI Variable Display"', '"Segoe UI Variable"', '"Segoe UI"', "system-ui",
          "-apple-system", "sans-serif",
        ],
        mono: ['"Cascadia Code"', '"Cascadia Mono"', "ui-monospace", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(14,35,64,0.05)",
        lift: "0 2px 4px rgba(14,35,64,0.06), 0 12px 28px -14px rgba(14,35,64,0.25)",
        page: "0 2px 4px rgba(14,35,64,0.12), 0 24px 48px -16px rgba(14,35,64,0.35)",
        seal: "0 1px 2px rgba(14,35,64,0.08)",
      },
      borderRadius: { xl: "0.75rem", "2xl": "1rem" },
      letterSpacing: { eyebrow: "0.08em" },
      keyframes: {
        // Starts partly visible: from opacity 0, a paused animation (background tab, a
        // browser saving power) left titles and cards invisible or washed out.
        rise: { "0%": { opacity: "0.6", transform: "translateY(3px)" }, "100%": { opacity: "1", transform: "none" } },
        pulseRing: { "0%": { boxShadow: "0 0 0 0 rgba(15,110,153,0.45)" }, "100%": { boxShadow: "0 0 0 10px rgba(15,110,153,0)" } },
        sweep: { "0%": { opacity: "0.2" }, "50%": { opacity: "0.55" }, "100%": { opacity: "0.2" } },
      },
      animation: {
        rise: "rise 320ms cubic-bezier(0.2, 0.7, 0.2, 1) both",
        "pulse-ring": "pulseRing 1.6s ease-out infinite",
        sweep: "sweep 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
