/**
 * [INPUT]: The mobile platform, saved connection labels, and a thread's environment ID.
 * [OUTPUT]: The computer name to display under a thread title.
 * [POS]: Shares the subtitle rule between the home list and the navigation sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts";
import type { Platform } from "react-native";
import type { SavedRemoteConnection } from "../../../lib/connection";

export function threadRowEnvironmentLabel(
  platform: typeof Platform.OS,
  connections: Readonly<Record<string, Pick<SavedRemoteConnection, "environmentLabel">>>,
  environmentId: EnvironmentId,
): string | null {
  if (platform !== "ios" && Object.keys(connections).length <= 1) return null;
  return connections[environmentId]?.environmentLabel ?? null;
}
