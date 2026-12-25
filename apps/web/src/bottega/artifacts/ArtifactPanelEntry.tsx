/**
 * [INPUT]: The current thread's visible turn items and the preview permission of its environment.
 * [OUTPUT]: Artifact tab icons and the thread's available preview actions.
 * [POS]: The right panel launcher for artifact previews in the conversation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useMessages } from "gt-react";
import { BoxesIcon } from "lucide-react";
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { PanelPickerMenu } from "../panel/PanelPicker";
import { artifactTypeIcons } from "./artifactTypeIcons";
import { useOpenArtifact } from "./openArtifactPreview";

export function ArtifactTabIcon({ type }: { type: OpenArtifactTypeId | undefined }) {
  const Icon = type ? artifactTypeIcons[type] : BoxesIcon;
  return <Icon aria-hidden className="size-3 shrink-0" />;
}

function useArtifactPicker(threadRef: ScopedThreadRef) {
  const m = useMessages();
  const turnItems = useTimelineVisibleTurnItems(threadRef);
  const canOpen = useEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope);
  const openArtifact = useOpenArtifact(threadRef);
  return {
    icon: BoxesIcon,
    label: <T>Artifacts</T>,
    items: canOpen
      ? turnItems
          .flatMap(({ item }) =>
            item.type === "system_notice" && item.openArtifactId !== undefined
              ? [
                  {
                    key: item.id,
                    icon: item.openArtifactType
                      ? artifactTypeIcons[item.openArtifactType]
                      : BoxesIcon,
                    name: artifactCardTitle(item, m),
                    onSelect: () => void openArtifact(item.id),
                  },
                ]
              : [],
          )
          .toReversed()
      : [],
  };
}

export function ArtifactPanelMenu({
  threadRef,
  onSelect,
}: {
  threadRef: ScopedThreadRef;
  onSelect: () => void;
}) {
  return <PanelPickerMenu {...useArtifactPicker(threadRef)} onSelect={onSelect} />;
}
