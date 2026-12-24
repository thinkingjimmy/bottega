/**
 * [INPUT]: Device hardware icon kind (laptop, desktop, server, cloud, phone, tablet, etc.).
 * [OUTPUT]: Crisp monochrome hardware glyphs matching the Connect map, list, and detail card.
 * [POS]: Shared visual iconography for desktop Connect UI components.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";

export type ConnectGlyphKind = EnvironmentMachineKind | "phone" | "tablet";

export function ConnectDeviceGlyph({
  kind,
  className = "size-4",
  strokeWidth = 1.8,
}: {
  readonly kind: ConnectGlyphKind;
  readonly className?: string;
  readonly strokeWidth?: number;
}) {
  switch (kind) {
    case "phone":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M11 18h2" />
        </svg>
      );
    case "tablet":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="4.5" y="2.5" width="15" height="19" rx="2.2" />
          <path d="M11 18h2" />
        </svg>
      );
    case "server":
    case "linux":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="6" rx="1.5" />
          <rect x="3" y="14" width="18" height="6" rx="1.5" />
        </svg>
      );
    case "cloud":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M17.5 19H7a4.5 4.5 0 0 1-.4-8.98A6 6 0 0 1 18.2 9.4 4.2 4.2 0 0 1 17.5 19Z" />
        </svg>
      );
    case "desktop":
    case "mac-mini":
    case "mac-studio":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      );
    case "laptop":
    default:
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="11" rx="2" />
          <path d="M2 19h20" />
        </svg>
      );
  }
}
