/**
 * [INPUT]: The mobile platform, saved connection labels, a thread's environment ID and template choice.
 * [OUTPUT]: The computer name to display under a thread title.
 * [POS]: Shares the subtitle rule between the home list and the navigation sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Platform } from "react-native";
import type { SavedRemoteConnection } from "../../../lib/connection";

type ConnectionLabels =
  | ReadonlyMap<EnvironmentId, string>
  | Readonly<Record<string, Pick<SavedRemoteConnection, "environmentLabel">>>;

function isLabelMap(
  connections: ConnectionLabels,
): connections is ReadonlyMap<EnvironmentId, string> {
  return connections instanceof Map;
}

export function threadRowEnvironmentLabel(
  platform: typeof Platform.OS,
  connections: ConnectionLabels,
  environmentId: EnvironmentId,
  explicit = false,
): string | null {
  const hideSingle = !explicit && platform !== "ios";
  if (isLabelMap(connections)) {
    if (hideSingle && connections.size <= 1) return null;
    return connections.get(environmentId) ?? null;
  }
  if (hideSingle && Object.keys(connections).length <= 1) return null;
  return connections[environmentId]?.environmentLabel ?? null;
}
