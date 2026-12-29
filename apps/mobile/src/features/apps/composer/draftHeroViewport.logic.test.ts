/**
 * [INPUT]: Representative phone, tablet, keyboard, and expanded-composer dimensions for new-thread drafts.
 * [OUTPUT]: Verification that the draft hero viewport matches the composer dock edge, collapses before clipping, and restores after shrinking back.
 * [POS]: Regression tests for draftHeroViewport.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  MIN_DRAFT_HERO_AVAILABLE_HEIGHT,
  resolveDraftHeroViewport,
} from "./draftHeroViewport.logic";

describe("resolveDraftHeroViewport", () => {
  it("keeps the hero visible with exact composer bottom inset when keyboard is closed or composer is compact", () => {
    const closed = resolveDraftHeroViewport({
      screenAreaHeight: 874,
      navigationHeaderHeight: 116,
      keyboardHeight: 0,
      keyboardStickyEnabled: true,
      composerKeyboardOffset: 28,
      controlBottomInset: 0,
      composerHeight: 116,
    });
    expect(closed.bottomInset).toBe(116);
    expect(closed.availableHeight).toBe(642);
    expect(closed.showsHero).toBe(true);

    const openCompact = resolveDraftHeroViewport({
      screenAreaHeight: 874,
      navigationHeaderHeight: 116,
      keyboardHeight: 336,
      keyboardStickyEnabled: true,
      composerKeyboardOffset: 28,
      controlBottomInset: 0,
      composerHeight: 116,
    });
    // KeyboardStickyView cancels composerKeyboardOffset while lifted, so bottomInset meets the dock top cleanly.
    expect(openCompact.bottomInset).toBe(336 - 28 + 116);
    expect(openCompact.availableHeight).toBe(874 - 116 - openCompact.bottomInset);
    expect(openCompact.showsHero).toBe(true);
  });

  it("collapses the hero when attachments grow the composer and restores it when shrinking back", () => {
    const baseInput = {
      screenAreaHeight: 874,
      navigationHeaderHeight: 116,
      keyboardHeight: 336,
      keyboardStickyEnabled: true,
      composerKeyboardOffset: 28,
      controlBottomInset: 0,
    };

    // Initially 222pt remains above the composer (hero shown, no inline fallback mounted).
    const initial = resolveDraftHeroViewport({
      ...baseInput,
      composerHeight: 228,
      inlineFallbackHeight: 0,
    });
    expect(initial.availableHeight).toBe(222);
    expect(initial.showsHero).toBe(true);

    // Attaching images grows the composer to 268pt (182pt left < 200pt), collapsing the hero.
    const expanded = resolveDraftHeroViewport({
      ...baseInput,
      composerHeight: 268,
      inlineFallbackHeight: 0,
    });
    expect(expanded.bottomInset).toBe(576);
    expect(expanded.availableHeight).toBe(182);
    expect(expanded.availableHeight).toBeLessThan(MIN_DRAFT_HERO_AVAILABLE_HEIGHT);
    expect(expanded.showsHero).toBe(false);

    // Once the 44pt inline fallback mounts inside the dock, measured composer height grows by 44pt.
    const expandedWithFallback = resolveDraftHeroViewport({
      ...baseInput,
      composerHeight: 312,
      inlineFallbackHeight: 44,
    });
    expect(expandedWithFallback.bottomInset).toBe(620);
    expect(expandedWithFallback.showsHero).toBe(false);

    // Removing the images shrinks the composer back by 40pt (228 + 44 = 272pt measured):
    // excluding the 44pt conditional fallback restores the hero instead of trapping it at 178pt.
    const shrunkBack = resolveDraftHeroViewport({
      ...baseInput,
      composerHeight: 272,
      inlineFallbackHeight: 44,
    });
    expect(shrunkBack.availableHeight).toBe(178);
    expect(shrunkBack.showsHero).toBe(true);
  });

  it("keeps the hero visible on taller phones while room remains and ignores keyboard lift when sticky mode is off", () => {
    const tallPhoneWithAttachments = resolveDraftHeroViewport({
      screenAreaHeight: 956,
      navigationHeaderHeight: 116,
      keyboardHeight: 336,
      keyboardStickyEnabled: true,
      composerKeyboardOffset: 28,
      controlBottomInset: 0,
      composerHeight: 268,
    });
    expect(tallPhoneWithAttachments.bottomInset).toBe(576);
    expect(tallPhoneWithAttachments.availableHeight).toBe(264);
    expect(tallPhoneWithAttachments.showsHero).toBe(true);

    const nonSticky = resolveDraftHeroViewport({
      screenAreaHeight: 852,
      navigationHeaderHeight: 100,
      keyboardHeight: 320,
      keyboardStickyEnabled: false,
      composerKeyboardOffset: 28,
      controlBottomInset: 16,
      composerHeight: 140,
    });
    expect(nonSticky.bottomInset).toBe(156);
    expect(nonSticky.availableHeight).toBe(596);
    expect(nonSticky.showsHero).toBe(true);
  });
});
