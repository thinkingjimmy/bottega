/**
 * [INPUT]: Current thread group icon, default color/monogram, and user picker actions.
 * [OUTPUT]: Decoupled icon-editor state machine transitions shared by web, desktop, and mobile.
 * [POS]: Pure Hermes-safe icon-editor state in packages/client-runtime without mobile-only SVG dependencies.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import {
  ProjectMonogramText,
  type ProjectIconColor,
  type ProjectIconOverride,
} from "@t3tools/contracts/project";
import { countProjectMonogramGraphemes } from "@t3tools/shared/projectMonogram";
import * as Schema from "effect/Schema";
import emojiRegex from "emoji-regex";

export type ThreadGroupIconTab = ProjectIconOverride["kind"];

export interface ThreadGroupIconEditorState {
  /** The active icon that will be saved (undefined = no icon). Decoupled from browseTab. */
  readonly selectedIcon: ProjectIconOverride | undefined;
  /** Currently viewed picker tab; switching tabs never mutates selectedIcon. */
  readonly browseTab: ThreadGroupIconTab;
  /** Color previewed in icon/monogram tabs and applied on explicit picks. */
  readonly browseColor: ProjectIconColor;
  /** Text currently typed in the monogram input. */
  readonly monogramInput: string;
  /** Text currently typed in mobile's emoji input. */
  readonly emojiInput: string;
}

const isProjectMonogramText = Schema.is(ProjectMonogramText);

export function extractFirstEmoji(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = emojiRegex().exec(trimmed);
  if (!match || match.index !== 0 || match[0].length > 32) return null;
  return match[0];
}

export function normalizeValidMonogram(raw: string): string | null {
  const text = raw.normalize("NFKC").trim().toUpperCase();
  if (!isProjectMonogramText(text)) return null;
  return countProjectMonogramGraphemes(text) <= 2 ? text : null;
}

export function createThreadGroupIconEditorState(input: {
  readonly currentIcon: ThreadGroup["icon"];
  readonly defaultColor: ProjectIconColor;
  readonly defaultMonogram: string;
}): ThreadGroupIconEditorState {
  const { currentIcon, defaultColor, defaultMonogram } = input;
  return {
    selectedIcon: currentIcon,
    browseTab: currentIcon?.kind ?? "lucide",
    browseColor: currentIcon && currentIcon.kind !== "emoji" ? currentIcon.color : defaultColor,
    monogramInput: currentIcon?.kind === "monogram" ? currentIcon.text : defaultMonogram,
    emojiInput: currentIcon?.kind === "emoji" ? currentIcon.emoji : "",
  };
}

export function switchThreadGroupIconTab(
  state: ThreadGroupIconEditorState,
  tab: ThreadGroupIconTab,
): ThreadGroupIconEditorState {
  if (state.browseTab === tab) return state;
  const browseColor =
    state.selectedIcon && state.selectedIcon.kind === tab && state.selectedIcon.kind !== "emoji"
      ? state.selectedIcon.color
      : state.browseColor;
  return { ...state, browseTab: tab, browseColor };
}

export function selectThreadGroupLucideIcon(
  state: ThreadGroupIconEditorState,
  iconName: string,
): ThreadGroupIconEditorState {
  return {
    ...state,
    selectedIcon: { kind: "lucide", name: iconName, color: state.browseColor },
  };
}

export function selectThreadGroupEmojiIcon(
  state: ThreadGroupIconEditorState,
  emoji: string,
): ThreadGroupIconEditorState {
  const valid = extractFirstEmoji(emoji);
  if (valid === null) return state;
  return {
    ...state,
    selectedIcon: { kind: "emoji", emoji: valid },
    emojiInput: valid,
  };
}

export function changeThreadGroupEmojiInput(
  state: ThreadGroupIconEditorState,
  raw: string,
): ThreadGroupIconEditorState {
  const valid = extractFirstEmoji(raw);
  return {
    ...state,
    emojiInput: raw,
    ...(valid !== null ? { selectedIcon: { kind: "emoji", emoji: valid } } : {}),
  };
}

export function selectThreadGroupIconColor(
  state: ThreadGroupIconEditorState,
  color: ProjectIconColor,
): ThreadGroupIconEditorState {
  if (state.browseTab === "lucide") {
    return {
      ...state,
      browseColor: color,
      ...(state.selectedIcon?.kind === "lucide"
        ? { selectedIcon: { ...state.selectedIcon, color } }
        : {}),
    };
  }
  if (state.browseTab === "monogram") {
    const valid = normalizeValidMonogram(state.monogramInput);
    if (valid !== null) {
      return {
        ...state,
        browseColor: color,
        selectedIcon: { kind: "monogram", text: valid, color },
      };
    }
    if (state.selectedIcon?.kind === "monogram") {
      return {
        ...state,
        browseColor: color,
        selectedIcon: { ...state.selectedIcon, color },
      };
    }
  }
  return { ...state, browseColor: color };
}

export function changeThreadGroupMonogramInput(
  state: ThreadGroupIconEditorState,
  raw: string,
): ThreadGroupIconEditorState {
  const valid = normalizeValidMonogram(raw);
  return {
    ...state,
    monogramInput: raw,
    ...(valid !== null
      ? { selectedIcon: { kind: "monogram", text: valid, color: state.browseColor } }
      : {}),
  };
}

export function applyThreadGroupMonogramIcon(
  state: ThreadGroupIconEditorState,
): ThreadGroupIconEditorState {
  const valid = normalizeValidMonogram(state.monogramInput);
  if (valid === null) return state;
  return {
    ...state,
    monogramInput: valid,
    selectedIcon: { kind: "monogram", text: valid, color: state.browseColor },
  };
}

export function removeThreadGroupIcon(
  state: ThreadGroupIconEditorState,
): ThreadGroupIconEditorState {
  return {
    ...state,
    selectedIcon: undefined,
    emojiInput: "",
  };
}
