/**
 * [INPUT]: Slash menu items of each command group.
 * [OUTPUT]: Tests for category narrowing and Tab cycling.
 * [POS]: Guards the slash menu categories that web keyboard navigation relies on.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";

import {
  buildComposerSlashActions,
  composerSlashMenuView,
  stepComposerSlashCategory,
} from "./composerSlashMenu.js";

const items = [
  { id: "skill", type: "skill" },
  { id: "model", type: "slash-command" },
  { id: "attach", type: "bottega-action", action: { kind: "attach" } },
  { id: "compact", type: "provider-slash-command" },
  { id: "app", type: "bottega-action", action: { kind: "create", skillId: "create-app" } },
] as const;

describe("composerSlashMenuView", () => {
  it("lists every group in menu order for all", () => {
    expect(composerSlashMenuView(items, "all").items.map(({ id }) => id)).toEqual([
      "attach",
      "app",
      "model",
      "compact",
      "skill",
    ]);
  });

  it("narrows to the chosen category", () => {
    const view = composerSlashMenuView(items, "conversation");
    expect(view.category).toBe("conversation");
    expect(view.items.map(({ id }) => id)).toEqual(["model"]);
    expect(view.groups).toHaveLength(5);
  });

  it("falls back to all when the filter empties the chosen category", () => {
    const view = composerSlashMenuView(
      items.filter(({ id }) => id !== "model"),
      "conversation",
    );
    expect(view.category).toBe("all");
    expect(view.items).toHaveLength(4);
  });
});

describe("stepComposerSlashCategory", () => {
  const groups = [{ id: "add" }, { id: "create" }] as const;

  it.each([
    ["all", 1, "add"],
    ["create", 1, "all"],
    ["all", -1, "create"],
    ["skills", 1, "add"],
  ] as const)("moves from %s by %i to %s", (current, step, next) => {
    expect(stepComposerSlashCategory(groups, current, step)).toBe(next);
  });
});

describe("buildComposerSlashActions", () => {
  const resolve = ((message: unknown) =>
    typeof message === "string" ? message : String(message)) as Parameters<
    typeof buildComposerSlashActions
  >[1];

  it("includes /review-ui and omits it once already attached to the draft", () => {
    const initial = buildComposerSlashActions(
      { prompt: "", canAttach: false, canSketch: false, canCreate: true },
      resolve,
    );
    expect(initial.some((item) => item.command === "review-ui")).toBe(true);

    const ref = formatComposerContextReference({
      kind: "bottega-skill",
      contextId: toKindScopedComposerContextId("bottega-skill", "ui-review"),
      label: "Review UI",
    });
    const afterSelect = buildComposerSlashActions(
      { prompt: `${ref} inspect settings`, canAttach: false, canSketch: false, canCreate: true },
      resolve,
    );
    expect(afterSelect.some((item) => item.command === "review-ui")).toBe(false);
  });
});
