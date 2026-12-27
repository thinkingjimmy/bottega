/**
 * [INPUT]: Decoupled thread group icon editor state transitions and mobile edit builders.
 * [OUTPUT]: Unit test coverage for tab-browse isolation, color restoration, icon removal, validation, and edit preservation.
 * [POS]: Unit tests beside packages/client-runtime/src/bottega/threadGroupEditorState.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentThreadShell } from "../state/models.ts";
import {
  buildMobileThreadGroupEdits,
  createMobileThreadGroupEditorDraft,
  editedMobileThreadGroup,
} from "./mobileThreadGroupEditor.ts";
import {
  applyThreadGroupMonogramIcon,
  changeThreadGroupEmojiInput,
  changeThreadGroupMonogramInput,
  createThreadGroupIconEditorState,
  extractFirstEmoji,
  normalizeValidMonogram,
  removeThreadGroupIcon,
  selectThreadGroupEmojiIcon,
  selectThreadGroupIconColor,
  selectThreadGroupLucideIcon,
  switchThreadGroupIconTab,
} from "./threadGroupEditorState.ts";

function makeThread(id: string, group: ThreadGroup | null): EnvironmentThreadShell {
  return {
    environmentId: EnvironmentId.make("env-1"),
    id: ThreadId.make(id),
    group,
    archivedAt: null,
    deletedAt: null,
  } as unknown as EnvironmentThreadShell;
}

describe("threadGroupEditorState", () => {
  it("keeps selectedIcon undefined when editing a group with no icon and browsing across tabs", () => {
    let state = createThreadGroupIconEditorState({
      currentIcon: undefined,
      defaultColor: "indigo",
      defaultMonogram: "多",
    });

    expect(state.selectedIcon).toBeUndefined();
    expect(state.browseTab).toBe("lucide");

    state = switchThreadGroupIconTab(state, "emoji");
    expect(state.selectedIcon).toBeUndefined();

    state = switchThreadGroupIconTab(state, "monogram");
    expect(state.selectedIcon).toBeUndefined();

    state = switchThreadGroupIconTab(state, "lucide");
    // Changing preview color on lucide tab while no icon is chosen does not fabricate an icon.
    state = selectThreadGroupIconColor(state, "emerald");
    expect(state.browseColor).toBe("emerald");
    expect(state.selectedIcon).toBeUndefined();

    // Picking an explicit icon applies the previewed color.
    state = selectThreadGroupLucideIcon(state, "kanban");
    expect(state.selectedIcon).toEqual({ kind: "lucide", name: "kanban", color: "emerald" });
  });

  it("never overwrites an existing emoji icon when switching tabs or previewing icon colors", () => {
    const initialDraft = createMobileThreadGroupEditorDraft(
      { id: "g-1", name: "Old Name", icon: { kind: "emoji", emoji: "🧠" } },
      [],
    );
    let state = initialDraft.iconState;

    expect(state.browseTab).toBe("emoji");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    state = switchThreadGroupIconTab(state, "lucide");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    state = selectThreadGroupIconColor(state, "rose");
    expect(state.browseColor).toBe("rose");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    state = switchThreadGroupIconTab(state, "monogram");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    // Saving still keeps the emoji and never blocks on an empty/unrelated tab.
    expect(
      editedMobileThreadGroup({
        ...initialDraft,
        name: "Renamed Group",
        iconState: state,
      }),
    ).toEqual({
      id: "g-1",
      name: "Renamed Group",
      icon: { kind: "emoji", emoji: "🧠" },
    });
  });

  it("recolors an active icon, restores its color after previewing another tab, and clears cleanly", () => {
    let state = createThreadGroupIconEditorState({
      currentIcon: { kind: "lucide", name: "rocket", color: "blue" },
      defaultColor: "blue",
      defaultMonogram: "R",
    });

    state = selectThreadGroupIconColor(state, "violet");
    expect(state.selectedIcon).toEqual({ kind: "lucide", name: "rocket", color: "violet" });

    state = switchThreadGroupIconTab(state, "emoji");
    state = selectThreadGroupEmojiIcon(state, "🦊");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🦊" });
    expect(state.emojiInput).toBe("🦊");

    state = removeThreadGroupIcon(state);
    expect(state.selectedIcon).toBeUndefined();
    expect(state.emojiInput).toBe("");
    expect(state.browseTab).toBe("emoji");

    // Round trip: red monogram -> preview blue under Icons -> return to Monogram restores red.
    let monogramState = createThreadGroupIconEditorState({
      currentIcon: { kind: "monogram", text: "UI", color: "red" },
      defaultColor: "blue",
      defaultMonogram: "UI",
    });
    monogramState = switchThreadGroupIconTab(monogramState, "lucide");
    monogramState = selectThreadGroupIconColor(monogramState, "blue");
    expect(monogramState.browseColor).toBe("blue");
    expect(monogramState.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "red" });

    monogramState = switchThreadGroupIconTab(monogramState, "monogram");
    expect(monogramState.browseColor).toBe("red");
    expect(monogramState.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "red" });
  });

  it("applies monogram on typing, color pick, or explicit badge apply while preserving selection on invalid text", () => {
    let state = createThreadGroupIconEditorState({
      currentIcon: { kind: "emoji", emoji: "🧠" },
      defaultColor: "indigo",
      defaultMonogram: "多",
    });

    state = switchThreadGroupIconTab(state, "monogram");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    // Typing invalid text and explicitly applying (e.g. pressing Enter) preserves the existing emoji.
    const invalidWithEmoji = applyThreadGroupMonogramIcon(
      changeThreadGroupMonogramInput(state, "XYZ"),
    );
    expect(invalidWithEmoji.monogramInput).toBe("XYZ");
    expect(invalidWithEmoji.selectedIcon).toEqual({ kind: "emoji", emoji: "🧠" });

    // Clicking the live badge applies the prefilled valid monogram without needing edits.
    state = applyThreadGroupMonogramIcon(state);
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "多", color: "indigo" });

    // Typing valid 2-grapheme text updates immediately; invalid >2 graphemes keeps last valid icon.
    state = changeThreadGroupMonogramInput(state, "ui");
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "indigo" });

    state = changeThreadGroupMonogramInput(state, "TOOLONG");
    expect(state.monogramInput).toBe("TOOLONG");
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "indigo" });

    // Explicit apply on invalid text also preserves the previous monogram instead of falling back.
    state = applyThreadGroupMonogramIcon(state);
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "indigo" });

    // Changing color while text is invalid still recolors the active monogram cleanly.
    state = selectThreadGroupIconColor(state, "amber");
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "UI", color: "amber" });

    // Typing valid CJK resumes immediately with the updated color.
    state = changeThreadGroupMonogramInput(state, "多栏");
    expect(state.selectedIcon).toEqual({ kind: "monogram", text: "多栏", color: "amber" });
  });

  it("extracts emojis safely and preserves previous icon on non-emoji mobile input", () => {
    expect(extractFirstEmoji("  🦊 hello")).toBe("🦊");
    expect(extractFirstEmoji("🇺🇸")).toBe("🇺🇸");
    expect(extractFirstEmoji("1️⃣")).toBe("1️⃣");
    expect(extractFirstEmoji("plain text")).toBeNull();
    expect(normalizeValidMonogram("  ab ")).toBe("AB");
    expect(normalizeValidMonogram("abc")).toBeNull();

    let state = createThreadGroupIconEditorState({
      currentIcon: { kind: "lucide", name: "bug", color: "red" },
      defaultColor: "blue",
      defaultMonogram: "B",
    });
    state = switchThreadGroupIconTab(state, "emoji");
    state = changeThreadGroupEmojiInput(state, "not an emoji");
    expect(state.emojiInput).toBe("not an emoji");
    expect(state.selectedIcon).toEqual({ kind: "lucide", name: "bug", color: "red" });

    state = changeThreadGroupEmojiInput(state, "🎯");
    expect(state.selectedIcon).toEqual({ kind: "emoji", emoji: "🎯" });
  });

  it("builds mobile group edits while preserving concurrent remote renames and member icons", () => {
    const group: ThreadGroup = { id: "g-1", name: "Old Name" };
    const icon: ThreadGroup["icon"] = { kind: "emoji", emoji: "🧠" };
    const initialThreads = [
      makeThread("t-1", { id: "g-1", name: "Old Name" }),
      makeThread("t-2", { id: "g-1", name: "Old Name", icon }),
    ];

    const draft = createMobileThreadGroupEditorDraft(group, initialThreads);
    expect(draft.iconState.selectedIcon).toEqual(icon);

    // Switching tabs without picking anything produces zero changes on save.
    const browsedDraft = {
      ...draft,
      iconState: switchThreadGroupIconTab(draft.iconState, "monogram"),
    };
    expect(buildMobileThreadGroupEdits(browsedDraft, initialThreads)).toEqual([]);

    // Changing only the icon preserves a concurrent rename on live threads.
    const liveRenamed = [
      makeThread("t-1", { id: "g-1", name: "Remote Name", icon }),
      makeThread("t-2", { id: "g-1", name: "Remote Name", icon }),
    ];
    const recoloredDraft = {
      ...draft,
      iconState: selectThreadGroupLucideIcon(
        switchThreadGroupIconTab(draft.iconState, "lucide"),
        "rocket",
      ),
    };
    const edits = buildMobileThreadGroupEdits(recoloredDraft, liveRenamed);
    expect(edits.map((entry) => entry.group)).toEqual([
      { id: "g-1", name: "Remote Name", icon: { kind: "lucide", name: "rocket", color: "blue" } },
      { id: "g-1", name: "Remote Name", icon: { kind: "lucide", name: "rocket", color: "blue" } },
    ]);
  });
});
