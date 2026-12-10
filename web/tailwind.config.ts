import type { Config } from "tailwindcss";

/**
 * Ordin's design tokens.
 *
 * The register is an evidence registry, not a SaaS dashboard: deep ink chrome, warm
 * archival paper for the working surface, brass reserved for the few things that carry
 * authority (the seal, the focus ring, the committed state). Colour is spent on meaning
 * — verified, needs attention, refused — and nowhere else.
 *
 * Fonts are system stacks only. `next/font/google` fetches from Google's CDN, which
 * breaks the air-gapped demo path (invariant 11). Segoe UI Variable and Cascadia ship
 * with Windows 11; the fallbacks carry the rest.
 */
export default {
  content: ["./app/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#070B16",
          900: "#0B1222",
          850: "#0F172B",
          800: "#141E36",
          700: "#1E2A47",
          600: "#2C3A5C",
          500: "#4A5877",
          // 4.5:1 on paper, paper-50, white and paper-200 - AA for body text.
          // #7481A0 measured 3.51:1 on paper and was used 77 times, all of it
          // text. The seven uses that sat on the dark sidebar moved to ink-300
          // first, because darkening this would have taken THOSE from 4.80:1 to
          // 3.36:1 - the same failure, on the other side of the page.
          400: "#5B6887",
          300: "#A3ADC4",
          200: "#CBD2E1",
          100: "#E6EAF2",
        },
        paper: {
          DEFAULT: "#F8FAFC",
          50: "#FFFFFF",
          100: "#F8FAFC",
          200: "#F1F5F9",
          300: "#E2E8F0",
          400: "#CBD5E1",
          // 600 was used (DashboardView) and never defined, so it rendered nothing.
          600: "#94A3B8",
        },
        // **Every shade the app's classes name is defined.** Tailwind emits no CSS for
        // a class whose shade is missing, silently: 33 uses (text-verified-800,
        // ring-caution-200, brass-900 ...) rendered as no colour at all, so banners
        // and borders lost their meaning without any build error. 200-400 are
        // interpolated between 100 and 500; 800-900 continue past 700.
        brass: {
          50: "#FFFBEB",
          100: "#FEF3C7",
          200: "#FDE68A",
          300: "#F59E0B",
          400: "#D97706",
          500: "#B45309",
          600: "#92400E",
          700: "#78350F",
          800: "#5C2A0C",
          900: "#451A03",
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
          "-apple-system", "BlinkMacSystemFont", '"Helvetica Neue"', "Arial", "sans-serif",
        ],
        display: [
          '"Segoe UI Variable Display"', '"Segoe UI Variable"', '"Segoe UI"', "system-ui",
          "-apple-system", "sans-serif",
        ],
        serif: [
          '"Iowan Old Style"', '"Palatino Linotype"', "Palatino", '"Book Antiqua"', "Georgia",
          "serif",
        ],
        mono: ['"Cascadia Code"', '"Cascadia Mono"', "ui-monospace", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(11,18,34,0.04), 0 1px 2px rgba(11,18,34,0.06)",
        lift: "0 1px 2px rgba(11,18,34,0.06), 0 8px 24px -12px rgba(11,18,34,0.22)",
        page: "0 2px 4px rgba(0,0,0,0.25), 0 24px 48px -16px rgba(0,0,0,0.55)",
        seal: "inset 0 0 0 1px rgba(216,180,110,0.35), 0 6px 20px -8px rgba(176,130,54,0.55)",
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      letterSpacing: { eyebrow: "0.14em" },
      keyframes: {
        // Starts partly visible: from opacity 0, a paused animation (background tab, a
        // browser saving power) left titles and cards invisible or washed out.
        rise: { "0%": { opacity: "0.55", transform: "translateY(4px)" }, "100%": { opacity: "1", transform: "none" } },
        pulseRing: { "0%": { boxShadow: "0 0 0 0 rgba(200,156,75,0.55)" }, "100%": { boxShadow: "0 0 0 10px rgba(200,156,75,0)" } },
        sweep: { "0%": { opacity: "0.2" }, "50%": { opacity: "0.55" }, "100%": { opacity: "0.2" } },
      },
      animation: {
        rise: "rise 420ms cubic-bezier(0.2, 0.7, 0.2, 1) both",
        "pulse-ring": "pulseRing 1.6s ease-out infinite",
        sweep: "sweep 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
