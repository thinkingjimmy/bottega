/**
 * [INPUT]: A persisted artifact turn item and its scoped thread.
 * [OUTPUT]: A chat card that opens the artifact in the thread's browser panel.
 * [POS]: The history entry for Open Artifact previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import { BoxesIcon } from "lucide-react";
import { useEnvironmentScope } from "~/state/session";
import { PanelOpenButton } from "../panel/PanelOpenButton";
import { useSpaceWorkbenchCardTarget } from "../space/spaceWorkbenchContext";
import { artifactTypeIcons } from "./artifactTypeIcons";
import { useOpenArtifact } from "./openArtifactPreview";

export function ArtifactCard({
  threadRef,
  item,
}: {
  threadRef: ScopedThreadRef;
  item: Parameters<typeof artifactCardTitle>[0] & {
    readonly id: TurnItemId;
    readonly openArtifactId?: typeof OpenArtifactId.Type | undefined;
  };
}) {
  const gt = useGT();
  const m = useMessages();
  const canOpen = useEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope);
  const openArtifact = useOpenArtifact(threadRef);
  const spaceWorkbench = useSpaceWorkbenchCardTarget();
  const title = artifactCardTitle(item, m);

  return (
    <PanelOpenButton
      title={title}
      icon={item.openArtifactType ? artifactTypeIcons[item.openArtifactType] : BoxesIcon}
      label={gt`Open artifact ${{ title }}`}
      disabled={!canOpen}
      onClick={() => {
        if (spaceWorkbench && item.openArtifactId) {
          spaceWorkbench.openArtifact({
            artifactId: item.openArtifactId,
            sourceThreadRef: threadRef,
            itemId: item.id,
            title,
            type: item.openArtifactType,
          });
          return;
        }
        void openArtifact(item.id);
      }}
    />
  );
}
