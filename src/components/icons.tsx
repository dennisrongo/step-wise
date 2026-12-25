import type { ReactNode } from "react";

// Monochrome SVG glyphs — currentColor, no emoji.

export function LinkSlash({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.5 14.5l5-5" />
      <path d="M11.5 6.6l1-1a3.6 3.6 0 0 1 5.1 5.1l-1 1" />
      <path d="M12.5 17.4l-1 1a3.6 3.6 0 0 1-5.1-5.1l1-1" />
      <path d="M3.5 3.5l17 17" />
    </svg>
  );
}

export function WarningIcon({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.3 3.9 2.4 18a1.9 1.9 0 0 0 1.7 2.9h15.8a1.9 1.9 0 0 0 1.7-2.9L13.7 3.9a1.9 1.9 0 0 0-3.4 0z" />
      <path d="M12 9.5v4.5" />
      <path d="M12 17.3h.01" />
    </svg>
  );
}

export function GearIcon({ size = 17 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function ChevronUp() {
  return (
    <svg viewBox="0 0 8 8" width="7" height="7" fill="currentColor" aria-hidden="true">
      <path d="M4 1.4 7.2 6.4H.8z" />
    </svg>
  );
}

export function ChevronDown() {
  return (
    <svg viewBox="0 0 8 8" width="7" height="7" fill="currentColor" aria-hidden="true">
      <path d="M4 6.6 .8 1.6H7.2z" />
    </svg>
  );
}

/** Shared frame for the small line glyphs below. */
function Glyph({
  size = 14,
  width = 2,
  children,
}: {
  size?: number;
  width?: number;
  children: ReactNode;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      {children}
    </svg>
  );
}

export const HeartIcon = () => (
  <Glyph width={2.3}>
    <path d="M12 20.5S3.5 15.6 3.5 9.4A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.5 2.4c0 6.2-8.5 11.1-8.5 11.1z" />
  </Glyph>
);

export const MoonIcon = () => (
  <Glyph width={2.3}>
    <path d="M20 14.3A8.4 8.4 0 0 1 9.7 4a8.4 8.4 0 1 0 10.3 10.3z" />
  </Glyph>
);

export const DistanceIcon = () => (
  <Glyph width={2.3}>
    <circle cx="6" cy="18.5" r="2.5" />
    <circle cx="18" cy="5.5" r="2.5" />
    <path d="M8.5 18.5H15a3.3 3.3 0 0 0 0-6.6H9a3.2 3.2 0 0 1 0-6.4h6.5" />
  </Glyph>
);

export const ActiveIcon = () => (
  <Glyph width={2.3}>
    <path d="M13.2 2.8 4.8 13.6h6.4l-.6 7.6 8.6-11h-6.6z" />
  </Glyph>
);

export const CloseIcon = () => (
  <Glyph size={17}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Glyph>
);

export const BackIcon = () => (
  <Glyph size={18} width={2.2}>
    <path d="M15 5l-7 7 7 7" />
  </Glyph>
);

export const MinusIcon = () => (
  <Glyph>
    <path d="M5 12h14" />
  </Glyph>
);

export const PlusIcon = () => (
  <Glyph>
    <path d="M5 12h14M12 5v14" />
  </Glyph>
);

export const ExternalIcon = () => (
  <Glyph size={12}>
    <path d="M7 17 17 7M8 7h9v9" />
  </Glyph>
);

export const DownloadIcon = () => (
  <Glyph size={15}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Glyph>
);

export const RefreshIcon = () => (
  <Glyph size={17}>
    <path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.6M20 3.8v4.8h-4.8" />
  </Glyph>
);
