/**
 * [INPUT]: Thread titles, subtitles, pane widths, and leading/trailing iOS header bar button counts.
 * [OUTPUT]: Unit tests for Bottega's iOS navigation-bar title menu truncation logic.
 * [POS]: Prevents both overly aggressive title/subtitle truncation and UIKit trailing-button overflow into More.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";
import {
  formatIosAppBarTitleMenu,
  formatIosThreadMenuTitle,
  resolveIosThreadHeaderPaneWidth,
} from "./iosThreadMenuTitle.logic";

function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}

describe("formatIosThreadMenuTitle", () => {
  it("uses available header space on a 402pt iPhone without cutting title and subtitle aggressively", () => {
    const result = formatIosThreadMenuTitle({
      title: "Check iOS App Icon Height Alignment On Home Screen",
      subtitle: "bottega · JimmyWong的MacBook Pro",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });

    const titleLine = firstLine(result.title);
    const subtitleLine = firstLine(result.subtitle);

    expect(titleLine.startsWith("Check iOS App Icon")).toBe(true);
    expect(titleLine.endsWith("…")).toBe(true);
    expect(result.title.replace("…\n", "")).toBe(
      "Check iOS App Icon Height Alignment On Home Screen",
    );

    expect(subtitleLine.startsWith("bottega · JimmyWong的MacBo")).toBe(true);
    expect(subtitleLine.endsWith("…")).toBe(true);
    expect(result.subtitle.replace("…\n", "")).toBe("bottega · JimmyWong的MacBook Pro");
  });

  it("bounds wide lowercase and uppercase runs so UIKit does not collapse trailing buttons into More", () => {
    const wideLower = formatIosThreadMenuTitle({
      title: "m".repeat(36),
      subtitle: "bottega · JimmyWong的Mac mini",
      paneWidth: 440,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    const wideUpper = formatIosThreadMenuTitle({
      title: "W".repeat(36),
      subtitle: "bottega · JimmyWong的Mac mini",
      paneWidth: 440,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    const narrow = formatIosThreadMenuTitle({
      title: "il".repeat(40),
      subtitle: "bottega · JimmyWong的Mac mini",
      paneWidth: 440,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });

    // On a 440pt iPhone, 17 'm's + ellipsis overflows UIKit's title menu into More.
    expect(firstLine(wideLower.title).length).toBeLessThanOrEqual(15);
    expect(firstLine(wideUpper.title).length).toBeLessThanOrEqual(14);
    expect(firstLine(narrow.title).length).toBeGreaterThan(35);
    // Subtitle fits naturally without truncation on 440pt.
    expect(wideLower.subtitle).toBe("bottega · JimmyWong的Mac mini");
  });

  it("adjusts available width for button counts, narrow split panes, and iOS subtitle font rules", () => {
    const title = "Fix navigation bar title and subtitle truncation on iOS";
    const subtitle = "bottega-mobile-workspace · JimmyWong的Mac mini";

    const twoTrailing = formatIosThreadMenuTitle({
      title,
      subtitle,
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    const oneTrailing = formatIosThreadMenuTitle({
      title,
      subtitle,
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 1,
    });
    const noLeading = formatIosThreadMenuTitle({
      title,
      subtitle,
      paneWidth: 402,
      leadingButtonCount: 0,
      trailingButtonCount: 2,
    });
    const noSubtitle = formatIosThreadMenuTitle({
      title,
      subtitle: "",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    const legacyIosNoSubtitle = formatIosThreadMenuTitle({
      title,
      subtitle,
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
      nativeSubtitleSupported: false,
    });
    const accentedSubtitle = formatIosThreadMenuTitle({
      title,
      subtitle,
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
      subtitleAccent: true,
    });

    expect(firstLine(oneTrailing.title).length).toBeGreaterThan(
      firstLine(twoTrailing.title).length,
    );
    expect(firstLine(noLeading.title).length).toBeGreaterThan(firstLine(twoTrailing.title).length);
    // Without a visible subtitle (empty or iOS <26) UIKit uses the larger 17pt title font.
    expect(firstLine(noSubtitle.title).length).toBeLessThan(firstLine(twoTrailing.title).length);
    expect(legacyIosNoSubtitle.title).toBe(noSubtitle.title);
    // Accent subtitles render at 13pt instead of 12pt.
    expect(firstLine(accentedSubtitle.subtitle).length).toBeLessThan(
      firstLine(twoTrailing.subtitle).length,
    );

    // Narrow 320pt split pane with Back + sidebar toggle (2 leading) and 2 trailing leaves 30pt for title.
    const narrowSplit = formatIosAppBarTitleMenu({
      title: "WWWWWWWW",
      subtitle: "bottega",
      paneWidth: 320,
      nativeSubtitleSupported: true,
      hasClose: false,
      hasLeadingAction: false,
      hasRootBack: false,
      hasSplitBack: false,
      hasSidebarToggle: true,
      hasCompose: false,
      hasOpenInspectorOverview: false,
      listBeside: false,
      guardBack: false,
      canGoBack: true,
      hasCloseInspector: false,
      actionCount: 2,
      menuCount: 0,
      hasConfirm: false,
    });
    expect(firstLine(narrowSplit.title)).toBe("W…");

    const zeroBudget = formatIosThreadMenuTitle({
      title: "WWWWWWWW",
      subtitle: "bottega",
      paneWidth: 270,
      leadingButtonCount: 2,
      trailingButtonCount: 2,
    });
    expect(zeroBudget.title).toBe("…\nWWWWWWWW");
  });

  it("leaves short labels untouched and handles ZWJ emoji, flags, keycaps, and combining marks at cut boundaries", () => {
    const short = formatIosThreadMenuTitle({
      title: "Fix iOS header",
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(short).toEqual({ title: "Fix iOS header", subtitle: "bottega" });

    // Place cuts both right before and right after multi-codepoint grapheme clusters (402pt -> 168pt title budget).
    const dropZwjFamily = formatIosThreadMenuTitle({
      title: "WWWWWWWWWW👨‍👩‍👧‍👦end",
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(dropZwjFamily.title)).toBe("WWWWWWWWWW…");

    const keepZwjFamily = formatIosThreadMenuTitle({
      title: "WWWWWWWWW👨‍👩‍👧‍👦WW",
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(keepZwjFamily.title)).toBe("WWWWWWWWW👨‍👩‍👧‍👦…");

    const keepFlag = formatIosThreadMenuTitle({
      title: "WWWWWWWWW🇨🇳WW",
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(keepFlag.title)).toBe("WWWWWWWWW🇨🇳…");

    const keepCombiningAccent = formatIosThreadMenuTitle({
      title: "WWWWWWWWcafe\u0301WW",
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(keepCombiningAccent.title)).toBe("WWWWWWWWcafe\u0301…");

    // Keycap emoji render at emoji width rather than narrow ASCII digit width.
    const keycaps = formatIosThreadMenuTitle({
      title: "1\ufe0f\u20e3".repeat(16),
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(keycaps.title)).toBe(`${"1\ufe0f\u20e3".repeat(7)}…`);

    // A non-emoji ZWJ must not zero out following Latin letters.
    const nonEmojiZwj = formatIosThreadMenuTitle({
      title: "W\u200d".repeat(20),
      subtitle: "bottega",
      paneWidth: 402,
      leadingButtonCount: 1,
      trailingButtonCount: 2,
    });
    expect(firstLine(nonEmojiZwj.title).split("W").length - 1).toBeLessThanOrEqual(11);
  });
});

describe("resolveIosThreadHeaderPaneWidth", () => {
  it("subtracts the active native or JS inspector column width only when a split auxiliary pane is visible", () => {
    expect(
      resolveIosThreadHeaderPaneWidth({
        contentPaneWidth: 1200,
        auxiliaryPaneVisible: true,
        supportsAuxiliaryPane: true,
        usesNativeWorkspaceColumns: true,
        nativeInspectorWidth: 300,
        auxiliaryPaneWidth: 480,
      }),
    ).toBe(900);

    expect(
      resolveIosThreadHeaderPaneWidth({
        contentPaneWidth: 1200,
        auxiliaryPaneVisible: true,
        supportsAuxiliaryPane: true,
        usesNativeWorkspaceColumns: false,
        nativeInspectorWidth: 300,
        auxiliaryPaneWidth: 480,
      }),
    ).toBe(720);

    expect(
      resolveIosThreadHeaderPaneWidth({
        contentPaneWidth: 960,
        auxiliaryPaneVisible: false,
        supportsAuxiliaryPane: true,
        usesNativeWorkspaceColumns: true,
        nativeInspectorWidth: 340,
        auxiliaryPaneWidth: 400,
      }),
    ).toBe(960);

    expect(
      resolveIosThreadHeaderPaneWidth({
        contentPaneWidth: 402,
        auxiliaryPaneVisible: true,
        supportsAuxiliaryPane: false,
        usesNativeWorkspaceColumns: false,
        nativeInspectorWidth: 260,
        auxiliaryPaneWidth: null,
      }),
    ).toBe(402);
  });
});
