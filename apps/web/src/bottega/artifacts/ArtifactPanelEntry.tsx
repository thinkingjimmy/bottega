/**
 * [INPUT]: The current thread's visible turn items and the preview permission of its environment.
 * [OUTPUT]: A list of the thread's artifact cards and their preview actions.
 * [POS]: The right panel launcher for artifact previews in the conversation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { artifactCardTitle } from "@t3tools/client-runtime/user-message";
import { AuthPreviewOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";
import { BoxesIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { PanelPicker, PanelPickerMenu } from "../panel/PanelPicker";
import { artifactTypeIcons } from "./artifactTypeIcons";
import { useOpenArtifact } from "./openArtifactPreview";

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

type PickerState = Pick<ComponentProps<typeof PanelPicker>, "open" | "onOpenChange">;

export function ArtifactPanelPicker({
  threadRef,
  ...state
}: PickerState & { threadRef: ScopedThreadRef }) {
  return <PanelPicker {...useArtifactPicker(threadRef)} {...state} />;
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
