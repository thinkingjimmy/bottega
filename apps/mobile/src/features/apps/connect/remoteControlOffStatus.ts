/**
 * [INPUT]: Host availability, connection state, and the translation function.
 * [OUTPUT]: Remote-control-off-aware status, accessibility, and subtitle text shared by pickers, drafts, and detail screens.
 * [POS]: Bottega's single decision point so inherited screens keep one marked call per site.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import { msg, type useGT } from "gt-react-native";

/** The "Remote control off" reading when the host's availability says so, else null. */
export function remoteControlOffStatusText(
  availability: EnvironmentListIssue | undefined,
  gt: ReturnType<typeof useGT>,
): string | null {
  return availability === "remoteControlOff"
    ? gt({ context: "connection status" })`Remote control off`
    : null;
}

/** The draft environment control accessibility label in all three connection readings. */
export function chooseEnvironmentAccessibilityLabel(
  gt: ReturnType<typeof useGT>,
  input: {
    readonly label: string;
    readonly connected: boolean;
    readonly availability: EnvironmentListIssue | undefined;
  },
): string {
  const { label } = input;
  if (input.connected) {
    return gt`Choose environment, ${{ label }}, Connected`;
  }
  if (input.availability === "remoteControlOff") {
    return gt`Choose environment, ${{ label }}, Remote control off`;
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
  return input.availability === "remoteControlOff"
    ? gt`${{ scope }} · Remote control off`
    : gt`${{ scope }} · Offline`;
}

/** The marked "Remote control off" label for a thread row pinned offline by such a host, else null. */
export function remoteControlOffRowLabel(
  status: string,
  availability: EnvironmentListIssue | undefined,
) {
  if (status !== "offline" || availability !== "remoteControlOff") return null;
  return msg({ context: "connection status" })`Remote control off`;
}
