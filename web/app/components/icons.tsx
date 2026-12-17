/**
 * Icons, drawn inline. No icon font and no package: an icon library is a dependency
 * shipped into every reader's browser (threat SUP-04) for twenty shapes.
 * Stroke-based, 1.6px, on a 20px grid, so they sit on the text baseline.
 */
type P = { className?: string };

function Svg({ className = "h-4 w-4", children }: P & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {children}
    </svg>
  );
}

export const IconCases = (p: P) => (
  <Svg {...p}><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h3.2l1.6 1.6h6.2A1.5 1.5 0 0 1 17 8.1v6.4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z" /></Svg>
);
// No shield icon, deliberately (threat AR-12). A shield over evidence reads as "this
// file is safe", and Ordin proves only that the bytes are the bytes that arrived - an
// authenticity claim, never a safety claim. Removed rather than left unused so that
// reintroducing one fails to compile instead of passing review.
export const IconPulse = (p: P) => (
  <Svg {...p}><path d="M2.5 10h3.2l1.8-4.5 3 9 1.9-4.5h5.1" /></Svg>
);
export const IconLock = (p: P) => (
  <Svg {...p}><rect x="4.5" y="9" width="11" height="8" rx="1.6" /><path d="M7 9V6.6a3 3 0 0 1 6 0V9" /></Svg>
);
export const IconDoc = (p: P) => (
  <Svg {...p}><path d="M5.5 2.8h6l3 3v11.4H5.5z" /><path d="M11.5 2.8v3h3M8 10h4.5M8 13h4.5" /></Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}><path d="m4.5 10.5 3.3 3.2L15.5 6" /></Svg>
);
export const IconAlert = (p: P) => (
  <Svg {...p}><path d="M10 3 2.8 16h14.4z" /><path d="M10 8.2v3.6M10 14h.01" /></Svg>
);
export const IconX = (p: P) => (
  <Svg {...p}><path d="m5.5 5.5 9 9m0-9-9 9" /></Svg>
);
export const IconArrowRight = (p: P) => (
  <Svg {...p}><path d="M4 10h11.5m-4.5-4.5L15.5 10 11 14.5" /></Svg>
);
export const IconChecklist = (p: P) => (
  <Svg {...p}><path d="M7.5 5.5h8M7.5 10h8M7.5 14.5h8M3.6 5.5l1 1 1.8-1.8M3.6 10l1 1 1.8-1.8M3.6 14.5l1 1 1.8-1.8" /></Svg>
);
export const IconSearch = (p: P) => (
  <Svg {...p}><circle cx="9" cy="9" r="5.2" /><path d="m12.8 12.8 3.7 3.7" /></Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}><path d="m8 5 5 5-5 5" /></Svg>
);
export const IconUpload = (p: P) => (
  <Svg {...p}><path d="M10 13.5V3.5m-4 4 4-4 4 4M3.5 13.5v2.2A1.3 1.3 0 0 0 4.8 17h10.4a1.3 1.3 0 0 0 1.3-1.3v-2.2" /></Svg>
);
export const IconRedact = (p: P) => (
  <Svg {...p}><rect x="3" y="4.5" width="14" height="3.4" rx="0.8" fill="currentColor" stroke="none" /><rect x="3" y="11.5" width="9" height="3.4" rx="0.8" fill="currentColor" stroke="none" /><path d="M14.5 13.2h2.5" /></Svg>
);
export const IconChain = (p: P) => (
  <Svg {...p}><path d="M8.2 11.8 11.8 8.2" /><path d="M9 6.2 10.4 4.8a3 3 0 0 1 4.3 4.3L13.3 10.5M10.9 13.8 9.5 15.2a3 3 0 0 1-4.3-4.3l1.4-1.4" /></Svg>
);
export const IconEye = (p: P) => (
  <Svg {...p}><path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z" /><circle cx="10" cy="10" r="2.2" /></Svg>
);
export const IconPen = (p: P) => (
  <Svg {...p}><path d="M13.2 3.8a1.9 1.9 0 0 1 2.7 2.7L7.2 15.2l-3.5.9.9-3.5z" /></Svg>
);
export const IconSpark = (p: P) => (
  <Svg {...p}><path d="M10 2.8v3.4M10 13.8v3.4M2.8 10h3.4M13.8 10h3.4M5 5l2.2 2.2M12.8 12.8 15 15M15 5l-2.2 2.2M7.2 12.8 5 15" /></Svg>
);
export const IconUser = (p: P) => (
  <Svg {...p}><circle cx="10" cy="7" r="3.2" /><path d="M3.8 17c.8-3.2 3.3-5 6.2-5s5.4 1.8 6.2 5" /></Svg>
);
export const IconLogout = (p: P) => (
  <Svg {...p}><path d="M12 6V4.5A1.5 1.5 0 0 0 10.5 3h-5A1.5 1.5 0 0 0 4 4.5v11A1.5 1.5 0 0 0 5.5 17h5a1.5 1.5 0 0 0 1.5-1.5V14M9 10h8.5m-3-3 3 3-3 3" /></Svg>
);
export const IconClock = (p: P) => (
  <Svg {...p}><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.8 1.8" /></Svg>
);
export const IconSettings = (p: P) => (
  <Svg {...p}><circle cx="10" cy="10" r="3" /><path d="M16.2 12.3a1.4 1.4 0 0 0 .3 1.6l.1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.4 1.4 0 0 0-1.6-.3 1.4 1.4 0 0 0-.9 1.3v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.4 1.4 0 0 0-.9-1.3 1.4 1.4 0 0 0-1.6.3l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.4 1.4 0 0 0 .3-1.6 1.4 1.4 0 0 0-1.3-.9h-.2a1.7 1.7 0 0 1 0-3.4h.2a1.4 1.4 0 0 0 1.3-.9 1.4 1.4 0 0 0-.3-1.6l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.4 1.4 0 0 0 1.6.3 1.4 1.4 0 0 0 .9-1.3v-.2a1.7 1.7 0 0 1 3.4 0v.2a1.4 1.4 0 0 0 .9 1.3 1.4 1.4 0 0 0 1.6-.3l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.4 1.4 0 0 0-.3 1.6 1.4 1.4 0 0 0 1.3.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.4 1.4 0 0 0-1.3.9z" /></Svg>
);
export const IconMic = (p: P) => (
  <Svg {...p}><rect x="7.4" y="2.8" width="5.2" height="9" rx="2.6" /><path d="M4.6 9.6a5.4 5.4 0 0 0 10.8 0M10 15v2.4" /></Svg>
);

// Area icons (Malkhana, laboratory, court, people). Still stroke-only, same grid.
// Still no shield (threat AR-12, above): access is drawn as a key, never a shield.
export const IconBox = (p: P) => (
  <Svg {...p}><path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5z" /><path d="m3 6.5 7 3.5 7-3.5M10 10v7M6.5 4.75l7 3.5" /></Svg>
);
export const IconFlask = (p: P) => (
  <Svg {...p}><path d="M7.8 2.8h4.4M8.5 2.8v4.6L4 15.2a1.3 1.3 0 0 0 1.1 2h9.8a1.3 1.3 0 0 0 1.1-2L11.5 7.4V2.8" /><path d="M5.9 12.2h8.2" /></Svg>
);
export const IconScale = (p: P) => (
  <Svg {...p}><path d="M10 3v14M6 17h8M4.5 5.5h11M10 4.2l0 1.3" /><path d="m4.5 5.5-2.2 5a2.3 2.3 0 0 0 4.4 0zM15.5 5.5l-2.2 5a2.3 2.3 0 0 0 4.4 0z" /></Svg>
);
export const IconUsers = (p: P) => (
  <Svg {...p}><circle cx="7.5" cy="7" r="2.8" /><path d="M2.5 16.5c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3" /><path d="M12.6 4.4a2.8 2.8 0 0 1 0 5.2M14.3 12.4c1.6.5 2.8 1.9 3.2 4.1" /></Svg>
);
export const IconKey = (p: P) => (
  <Svg {...p}><circle cx="6.8" cy="13.2" r="3.3" /><path d="m9.2 10.8 7.3-7.3M14.2 5.8l2 2M12.2 7.8l1.6 1.6" /></Svg>
);
export const IconBolt = (p: P) => (
  <Svg {...p}><path d="M11 2.5 4.5 11.2h5L9 17.5l6.5-8.7h-5z" /></Svg>
);
export const IconLanguage = (p: P) => (
  <Svg {...p}><path d="M3 4.5h7M6.5 3v1.5M8.6 4.5c-.6 3.4-2.6 5.9-5.3 7.1M5 7.6c.9 1.6 2.3 2.9 4 3.6" /><path d="m10.5 17 3-7.5 3 7.5M11.4 14.8h4.2" /></Svg>
);
export const IconServer = (p: P) => (
  <Svg {...p}><rect x="3.2" y="3.2" width="13.6" height="5.6" rx="1.4" /><rect x="3.2" y="11.2" width="13.6" height="5.6" rx="1.4" /><path d="M6.2 6h.01M6.2 14h.01M9.5 6h4.3M9.5 14h4.3" /></Svg>
);
export const IconTrash = (p: P) => (
  <Svg {...p}><path d="M3.8 5.5h12.4M8 5.5V3.8h4v1.7M5.4 5.5l.8 11h7.6l.8-11M8.4 8.5v5M11.6 8.5v5" /></Svg>
);

export function Seal({ className = "h-9 w-9" }: P) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={className}>
      <circle cx="20" cy="20" r="15.2" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="0.8" strokeDasharray="1.4 1.6" />
      {/* **An "O" monogram, not a shield.** The seal was a shield with a tick, on every
          page and on the sign-in screen - the one image AR-12 rules out, because a
          shield over evidence reads as "this file is safe". Ordin attests only that
          bytes are the bytes that arrived. */}
      <circle cx="20" cy="20" r="11" fill="#0E2340" />
      <circle cx="20" cy="20" r="6.2" fill="none" stroke="#D0E6F0" strokeWidth="2.4" />
      <path d="M20 11.6v3.2M20 25.2v3.2" stroke="#D0E6F0" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
