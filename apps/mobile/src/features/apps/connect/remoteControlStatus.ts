/**
 * [INPUT]: Host availability, connection state, and the translation function.
 * [OUTPUT]: The two remote control readings of a computer that cannot be used from here, "Remote control off" (the user's choice) and "Remote control paused" (the account's doing), as status, accessibility, subtitle, and thread row text shared by pickers, drafts, and detail screens.
 * [POS]: Bottega's single decision point so inherited screens keep one marked call per site.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import { msg, type useGT } from "gt-react-native";

/** The "Remote control off" or "Remote control paused" reading when the host's availability says so, else null. */
export function remoteControlStatusText(
  availability: EnvironmentListIssue | undefined,
  gt: ReturnType<typeof useGT>,
): string | null {
  if (availability === "remoteControlOff") {
    return gt({ context: "connection status" })`Remote control off`;
  }
  if (availability === "remoteControlPaused") {
    return gt({ context: "connection status" })`Remote control paused`;
  }
  return null;
}

/** The draft environment control accessibility label in all four connection readings. */
export function chooseEnvironmentAccessibilityLabel(
  gt: ReturnType<typeof useGT>,
  input: {
    readonly label: string;
    readonly connected: boolean;
    readonly showsOffline?: boolean | undefined;
    readonly availability: EnvironmentListIssue | undefined;
  },
): string | undefined {
  const { label } = input;
  if (input.connected) {
    return gt`Choose environment, ${{ label }}, Connected`;
  }
  if (input.showsOffline === false) {
    return undefined;
  }
  if (input.availability === "remoteControlOff") {
    return gt`Choose environment, ${{ label }}, Remote control off`;
  }
  if (input.availability === "remoteControlPaused") {
    return gt`Choose environment, ${{ label }}, Remote control paused`;
  }
  return gt`Choose environment, ${{ label }}, Offline`;
}

/** The detail subtitle of a disconnected host: the scope with its offline-style reading. */
export function disconnectedScopeSubtitle(
  gt: ReturnType<typeof useGT>,
  input: {
    readonly scope: string;
    readonly availability: EnvironmentListIssue | undefined;
  },
): string {
  const { scope } = input;
  if (input.availability === "remoteControlOff") {
    return gt`${{ scope }} · Remote control off`;
  }
  if (input.availability === "remoteControlPaused") {
    return gt`${{ scope }} · Remote control paused`;
  }
  return gt`${{ scope }} · Offline`;
}

/** The marked remote control label for a thread row pinned offline by such a host, else null. */
export function remoteControlRowLabel(
  status: string,
  availability: EnvironmentListIssue | undefined,
) {
  if (status !== "offline") return null;
  if (availability === "remoteControlOff") {
    return msg({ context: "connection status" })`Remote control off`;
  }
  if (availability === "remoteControlPaused") {
    return msg({ context: "connection status" })`Remote control paused`;
  }
  return null;
}
