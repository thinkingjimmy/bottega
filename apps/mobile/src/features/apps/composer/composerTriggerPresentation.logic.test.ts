/**
 * [INPUT]: Viewport, keyboard, composer height, and trigger query combinations plus filtered trigger menu view models.
 * [OUTPUT]: Unit test coverage for adaptive popover/strip/sheet presentation decisions and filtered Quick Strip item flattening.
 * [POS]: Verifies portrait, hardware-keyboard, and cramped landscape edge cases without native runtime mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildComposerTriggerMenuView,
  type ComposerTriggerMenuItemLike,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { describe, expect, it } from "vite-plus/test";

import {
  COMPOSER_TRIGGER_MAX_POPOVER_HEIGHT,
  COMPOSER_TRIGGER_MIN_POPOVER_HEIGHT,
  COMPOSER_TRIGGER_STRIP_HEIGHT,
  COMPOSER_TRIGGER_STRIP_MAX_DIRECT_ITEMS,
  buildComposerTriggerStripItems,
  resolveComposerTriggerPresentation,
} from "./composerTriggerPresentation.logic";

interface TestItem extends ComposerTriggerMenuItemLike {
  readonly label: string;
}

describe("resolveComposerTriggerPresentation", () => {
  it("uses an inline popover capped to available space on portrait phones with soft keyboard", () => {
    const result = resolveComposerTriggerPresentation({
      windowHeight: 852,
      topBarInset: 103,
      composerHeight: 104,
      keyboardVisible: true,
      keyboardHeight: 336,
      query: "",
    });

    // 852 - 336 - 103 - 104 - 28 = 281pt >= 220pt
    expect(result.isSoftKeyboardOpen).toBe(true);
    expect(result.availableHeight).toBe(281);
    expect(result.presentation).toBe("popover");
    expect(result.maxPopoverHeight).toBe(281);
  });

  it("caps popover height to 320pt on tall portrait phones and iPads", () => {
    const result = resolveComposerTriggerPresentation({
      windowHeight: 1024,
      topBarInset: 74,
      composerHeight: 96,
      keyboardVisible: true,
      keyboardHeight: 320,
      query: "",
    });

    expect(result.presentation).toBe("popover");
    expect(result.maxPopoverHeight).toBe(COMPOSER_TRIGGER_MAX_POPOVER_HEIGHT);
  });

  it("opens the native sheet directly for bare triggers in cramped foldable split-view and uses the Quick Strip when filtering fits", () => {
    const bare = resolveComposerTriggerPresentation({
      windowHeight: 720,
      topBarInset: 88,
      composerHeight: 112,
      keyboardVisible: true,
      keyboardHeight: 310,
      query: "",
    });
    const filtered = resolveComposerTriggerPresentation({
      windowHeight: 720,
      topBarInset: 88,
      composerHeight: 112,
      keyboardVisible: true,
      keyboardHeight: 310,
      query: "app",
    });

    // 720 - 310 - 88 - 112 - 28 = 182pt (44 <= 182 < 220)
    expect(bare.availableHeight).toBe(182);
    expect(bare.presentation).toBe("sheet");
    expect(filtered.availableHeight).toBe(182);
    expect(filtered.presentation).toBe("strip");
  });

  it("falls back to the native sheet even while filtering when less than the 44pt strip height remains", () => {
    const shortLandscape = resolveComposerTriggerPresentation({
      windowHeight: 393,
      topBarInset: 44,
      composerHeight: 100,
      keyboardVisible: true,
      keyboardHeight: 196,
      query: "app",
    });
    const tallDraftLandscape = resolveComposerTriggerPresentation({
      windowHeight: 720,
      topBarInset: 88,
      composerHeight: 270,
      keyboardVisible: true,
      keyboardHeight: 310,
      query: "app",
    });

    // 393 - 196 - 44 - 100 - 28 = 25pt < 44pt
    expect(shortLandscape.availableHeight).toBe(25);
    expect(shortLandscape.availableHeight).toBeLessThan(COMPOSER_TRIGGER_STRIP_HEIGHT);
    expect(shortLandscape.presentation).toBe("sheet");

    // 720 - 310 - 88 - 270 - 28 = 24pt < 44pt
    expect(tallDraftLandscape.availableHeight).toBe(24);
    expect(tallDraftLandscape.presentation).toBe("sheet");
  });

  it("treats iPadOS hardware keyboard shortcut bars (<= 80pt) as spacious popover mode", () => {
    const result = resolveComposerTriggerPresentation({
      windowHeight: 744,
      topBarInset: 74,
      composerHeight: 110,
      keyboardVisible: true,
      keyboardHeight: 60,
      query: "",
    });

    expect(result.isSoftKeyboardOpen).toBe(false);
    expect(result.presentation).toBe("popover");
    expect(result.maxPopoverHeight).toBe(COMPOSER_TRIGGER_MAX_POPOVER_HEIGHT);
  });

  it("switches to popover right at the 220pt threshold and strip right at the 44pt threshold", () => {
    const atPopoverMin = resolveComposerTriggerPresentation({
      windowHeight: 680,
      topBarInset: 60,
      composerHeight: 100,
      keyboardVisible: true,
      keyboardHeight: 272,
      query: "",
    });
    const justBelowPopoverMin = resolveComposerTriggerPresentation({
      windowHeight: 679,
      topBarInset: 60,
      composerHeight: 100,
      keyboardVisible: true,
      keyboardHeight: 272,
      query: "",
    });
    const atStripMin = resolveComposerTriggerPresentation({
      windowHeight: 504,
      topBarInset: 60,
      composerHeight: 100,
      keyboardVisible: true,
      keyboardHeight: 272,
      query: "a",
    });
    const justBelowStripMin = resolveComposerTriggerPresentation({
      windowHeight: 503,
      topBarInset: 60,
      composerHeight: 100,
      keyboardVisible: true,
      keyboardHeight: 272,
      query: "a",
    });

    expect(atPopoverMin.availableHeight).toBe(COMPOSER_TRIGGER_MIN_POPOVER_HEIGHT);
    expect(atPopoverMin.presentation).toBe("popover");
    expect(justBelowPopoverMin.availableHeight).toBe(COMPOSER_TRIGGER_MIN_POPOVER_HEIGHT - 1);
    expect(justBelowPopoverMin.presentation).toBe("sheet");
    expect(atStripMin.availableHeight).toBe(COMPOSER_TRIGGER_STRIP_HEIGHT);
    expect(atStripMin.presentation).toBe("strip");
    expect(justBelowStripMin.availableHeight).toBe(COMPOSER_TRIGGER_STRIP_HEIGHT - 1);
    expect(justBelowStripMin.presentation).toBe("sheet");
  });
});

describe("buildComposerTriggerStripItems", () => {
  const sampleMentionItems: TestItem[] = [
    { id: "path:a.ts", type: "path", label: "a.ts" },
    { id: "path:b.ts", type: "path", label: "b.ts" },
    { id: "thread:1", type: "thread", label: "Fix auth" },
    { id: "skill:review", type: "skill", label: "review" },
    { id: "model:opus", type: "model", label: "Claude Opus" },
  ];

  it("flattens search groups in priority order and caps direct chips to 12 when typing a query", () => {
    const manyFiles: TestItem[] = Array.from({ length: 15 }, (_, index) => ({
      id: `path:file-${index}.ts`,
      type: "path",
      label: `file-${index}.ts`,
    }));
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "file",
      items: manyFiles,
      drilledCategory: null,
      lockedFromDollar: false,
      mruIds: [],
      fallbackRecentIds: [],
    });

    const items = buildComposerTriggerStripItems(view);

    expect(items).toHaveLength(COMPOSER_TRIGGER_STRIP_MAX_DIRECT_ITEMS);
    expect(items[0]?.id).toBe("path:file-0.ts");
  });

  it("shows filtered skills for locked $ triggers", () => {
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "rev",
      items: sampleMentionItems,
      drilledCategory: null,
      lockedFromDollar: true,
      mruIds: [],
      fallbackRecentIds: [],
    });

    const items = buildComposerTriggerStripItems(view);

    expect(items.map((item) => item.id)).toEqual(["skill:review"]);
  });
});
