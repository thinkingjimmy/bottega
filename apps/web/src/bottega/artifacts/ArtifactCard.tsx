/**
 * [INPUT]: A persisted artifact turn item and its scoped thread.
 * [OUTPUT]: A chat card that opens the artifact in the thread's browser panel.
 * [POS]: The history entry for Open Artifact previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { AuthPreviewOperateScope, type ScopedThreadRef, type TurnItemId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { BoxesIcon } from "lucide-react";
import { useEnvironmentScope } from "~/state/session";
import { PanelOpenButton } from "../panel/PanelOpenButton";
import { artifactTypeIcons } from "./artifactTypeIcons";
import { useOpenArtifact } from "./openArtifactPreview";

export function ArtifactCard({
  threadRef,
  item,
}: {
  threadRef: ScopedThreadRef;
  item: Parameters<typeof artifactCardTitle>[0] & { readonly id: TurnItemId };
}) {
  const gt = useGT();
  const m = useMessages();
  const canOpen = useEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope);
  const openArtifact = useOpenArtifact(threadRef);
  const title = artifactCardTitle(item, m);

  return (
    <PanelOpenButton
      title={title}
      icon={item.openArtifactType ? artifactTypeIcons[item.openArtifactType] : BoxesIcon}
      label={gt("Open artifact {title}", { title })}
      disabled={!canOpen}
      onClick={() => void openArtifact(item.id)}
    />
  );
}
