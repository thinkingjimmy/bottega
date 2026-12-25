import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

// bottega: Preserve Open Artifact card metadata, reparenting sessionKey, and pre-warm the preview tunnel.
import {
  artifactPreviewSessionKey,
  type LocalPreviewArtifactRef,
} from "../apps/artifacts/artifactOpenMode.logic";
import { prewarmPreviewTunnel } from "../apps/artifacts/previewTunnelBridge";
// bottega: Reuse full-screen editors only after the inspector declines the open.
import { presentResolvedCard } from "../apps/artifacts/recentArtifactSessions";
import { uuidv4 } from "../../lib/uuid";
import { useOpenThreadInspector } from "../threads/thread-inspector-navigation";

/** Opens an environment's localhost page on this device: in the inspector pane where there is one. */
export function useOpenLocalPreview() {
  const navigation = useNavigation();
  const openInspector = useOpenThreadInspector();
  return (
    source: { readonly environmentId: string; readonly threadId: string },
    url: string,
    // bottega: Carry optional Open Artifact card metadata and reparenting session key.
    artifact?: LocalPreviewArtifactRef,
    sessionKey?: string,
  ) => {
    // bottega: Start fetching the tunnel ticket and warming the mux socket while navigating.
    const environmentId = source.environmentId as EnvironmentId;
    prewarmPreviewTunnel(environmentId);
    const resolvedSessionKey =
      sessionKey ??
      (artifact ? artifactPreviewSessionKey(source.environmentId, artifact) : uuidv4());
    if (
      openInspector(source, {
        type: "localPreview",
        ...source,
        url,
        ...(artifact ? { artifact } : {}),
        sessionKey: resolvedSessionKey,
      })
    )
      return;
    // bottega: Check the verified card and URL before mounting a new modal.
    if (artifact && presentResolvedCard(environmentId, artifact, url)) return;
    navigation.navigate("ThreadLocalPreview", {
      environmentId: source.environmentId,
      url,
      ...(artifact ? { artifact } : {}),
      sessionKey: resolvedSessionKey,
    });
  };
}
