import { useNavigation } from "@react-navigation/native";

// bottega: Preserve Open Artifact card metadata so LocalPreview can fall back to or switch to the streamed browser.
import type { LocalPreviewArtifactRef } from "../threads/artifact-feedback/artifactOpenMode.logic";
import { useOpenThreadInspector } from "../threads/thread-inspector-navigation";

/** Opens an environment's localhost page on this device: in the inspector pane where there is one. */
export function useOpenLocalPreview() {
  const navigation = useNavigation();
  const openInspector = useOpenThreadInspector();
  return (
    source: { readonly environmentId: string; readonly threadId: string },
    url: string,
    // bottega: Carry optional Open Artifact card metadata for streamed-browser fallback.
    artifact?: LocalPreviewArtifactRef,
  ) => {
    if (
      openInspector(source, {
        type: "localPreview",
        ...source,
        url,
        ...(artifact ? { artifact } : {}),
      })
    )
      return;
    navigation.navigate("ThreadLocalPreview", {
      environmentId: source.environmentId,
      url,
      ...(artifact ? { artifact } : {}),
    });
  };
}
