/**
 * [INPUT]: Mobile thread group drafts using the decoupled icon-editor state and live thread shells.
 * [OUTPUT]: Mobile draft creation, save payload derivation, and membership edits delegating to upstream threadGroupEditor.
 * [POS]: Mobile-only adapter kept separate from threadGroupEditorState so web never imports the mobile lucide bundle.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import type { EnvironmentThreadShell } from "../state/models.ts";
import { editedThreadGroup, groupDraft, threadGroupEdits } from "../threadGroupEditor.ts";
import {
  createThreadGroupIconEditorState,
  type ThreadGroupIconEditorState,
} from "./threadGroupEditorState.ts";

export interface MobileThreadGroupEditorDraft {
  readonly id: string;
  readonly originalName: string;
  readonly originalIcon: ThreadGroup["icon"];
  readonly name: string;
  readonly iconState: ThreadGroupIconEditorState;
}

function toUpstreamThreadGroupDraft(draft: MobileThreadGroupEditorDraft) {
  const { selectedIcon } = draft.iconState;
  const base = {
    id: draft.id,
    originalName: draft.originalName,
    originalIcon: draft.originalIcon,
    name: draft.name,
  };
  if (!selectedIcon) {
    return {
      ...base,
      mode: "lucide" as const,
      color: "blue" as const,
      iconName: undefined,
      emoji: "",
      letters: "",
    };
  }
  if (selectedIcon.kind === "lucide") {
    return {
      ...base,
      mode: "lucide" as const,
      color: selectedIcon.color,
      iconName: selectedIcon.name,
      emoji: "",
      letters: "",
    };
  }
  if (selectedIcon.kind === "emoji") {
    return {
      ...base,
      mode: "emoji" as const,
      color: "blue" as const,
      iconName: undefined,
      emoji: selectedIcon.emoji,
      letters: "",
    };
  }
  return {
    ...base,
    mode: "monogram" as const,
    color: selectedIcon.color,
    iconName: undefined,
    emoji: "",
    letters: selectedIcon.text,
  };
}

export function createMobileThreadGroupEditorDraft(
  group: ThreadGroup,
  threads: readonly EnvironmentThreadShell[],
): MobileThreadGroupEditorDraft {
  const base = groupDraft(group, threads);
  return {
    id: base.id,
    originalName: base.originalName,
    originalIcon: base.originalIcon,
    name: base.name,
    iconState: createThreadGroupIconEditorState({
      currentIcon: base.originalIcon,
      defaultColor: base.color,
      defaultMonogram: base.letters,
    }),
  };
}

export function editedMobileThreadGroup(draft: MobileThreadGroupEditorDraft): ThreadGroup | null {
  return editedThreadGroup(toUpstreamThreadGroupDraft(draft));
}

export function buildMobileThreadGroupEdits(
  draft: MobileThreadGroupEditorDraft,
  threads: readonly EnvironmentThreadShell[],
) {
  return threadGroupEdits(toUpstreamThreadGroupDraft(draft), threads);
}
