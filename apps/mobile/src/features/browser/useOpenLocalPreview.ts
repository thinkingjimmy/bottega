import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

// bottega: Preserve Open Artifact card metadata, reparenting sessionKey, and pre-warm the preview tunnel.
import {
  artifactPreviewSessionKey,
  type LocalPreviewArtifactRef,
} from "../apps/artifacts/artifactOpenMode.logic";
import { prewarmPreviewTunnel } from "../apps/artifacts/previewTunnelBridge";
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
    prewarmPreviewTunnel(source.environmentId as EnvironmentId);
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
    navigation.navigate("ThreadLocalPreview", {
      environmentId: source.environmentId,
      url,
      ...(artifact ? { artifact } : {}),
      sessionKey: resolvedSessionKey,
    });
  };
}
