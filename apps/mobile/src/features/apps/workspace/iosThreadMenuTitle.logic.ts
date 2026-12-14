/**
 * [INPUT]: iOS navigation bar title, subtitle, pane width, typography flags, and bar button state.
 * [OUTPUT]: First-line-truncated title and subtitle strings sized to UIKit's native SF Pro bar metrics.
 * [POS]: Prevents UIKit title-menu headers from either truncating aggressively or pushing trailing items into More.
 * [PROTOCOL]: Update this header when making changes.
 */

import { graphemeCutIndex, trimCutPrefix } from "@t3tools/shared/String";

// Measured SF Pro advance ratios (max of 15pt Semibold and 12pt Regular, rounded up to 0.01 em)
// for printable ASCII code points 0x20 (' ') through 0x7E ('~').
const ASCII_EM_HUNDREDTHS: readonly number[] = [
  29, 33, 52, 65, 65, 98, 72, 32, 40, 40, 48, 65, 32, 48, 32, 31, 65, 48, 62, 64, 66, 64, 66, 58,
  66, 66, 32, 32, 65, 65, 65, 53, 92, 70, 67, 72, 73, 60, 58, 75, 76, 29, 57, 68, 57, 88, 75, 78,
  65, 78, 67, 65, 64, 74, 69, 98, 70, 68, 67, 40, 31, 40, 65, 60, 50, 57, 63, 57, 63, 58, 38, 62,
  61, 26, 26, 57, 27, 90, 60, 60, 62, 62, 40, 54, 38, 60, 56, 81, 55, 57, 55, 40, 27, 40, 65,
];

const ZERO_WIDTH_EXTENDER = /[\p{M}\p{Grapheme_Extend}\p{Emoji_Modifier}]/u;
const EXTENDED_PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const REGIONAL_INDICATOR = /\p{RI}/u;
const COMBINING_ENCLOSING_KEYCAP = 0x20e3;
const ZWJ = "\u200d";

const ELLIPSIS_UNITS = 0.89;
const EMOJI_UNITS = 1.42;

// UIKit Liquid Glass bar metrics: 16pt/20pt side margins (<414pt vs >=414pt), 46pt single button,
// 108pt shared 2-button pill (+58pt per extra button), 12pt leading gap, and 26pt title chevron.
const NARROW_BAR_MARGINS = 32;
const WIDE_BAR_MARGINS = 40;
const WIDE_BAR_THRESHOLD = 414;
const SINGLE_BUTTON_WIDTH = 46;
const BUTTON_TO_TITLE_GAP = 12;
const EXTRA_LEADING_BUTTON_WIDTH = 56;
const TWO_TRAILING_PILL_WIDTH = 108;
const EXTRA_TRAILING_BUTTON_WIDTH = 58;
const TRAILING_TITLE_GAP = 10;
const TITLE_CHEVRON_WIDTH = 26;

// Bottega keeps UIKit's native navigation title font (15pt Semibold when UIKit renders a subtitle
// on iOS 26+, 17pt without), and 12pt Regular for standard subtitles (13pt when accented).
const TITLE_WITH_SUBTITLE_FONT_SIZE = 15;
const TITLE_ONLY_FONT_SIZE = 17;
const SUBTITLE_FONT_SIZE = 12;
const ACCENT_SUBTITLE_FONT_SIZE = 13;

export interface IosThreadMenuTitleInput {
  readonly title: string;
  readonly subtitle: string;
  readonly paneWidth: number;
  readonly leadingButtonCount: number;
  readonly trailingButtonCount: number;
  readonly subtitleAccent?: boolean | undefined;
  readonly nativeSubtitleSupported?: boolean | undefined;
}

export interface IosAppBarTitleMenuInput {
  readonly title: string;
  readonly subtitle: string;
  readonly paneWidth: number;
  readonly subtitleAccent?: boolean | undefined;
  readonly nativeSubtitleSupported: boolean;
  readonly hasClose: boolean;
  readonly hasLeadingAction: boolean;
  readonly hasRootBack: boolean;
  readonly hasSplitBack: boolean;
  readonly hasSidebarToggle: boolean;
  readonly hasCompose: boolean;
  readonly hasOpenInspectorOverview: boolean;
  readonly listBeside: boolean;
  readonly guardBack: boolean;
  readonly canGoBack: boolean;
  readonly hasCloseInspector: boolean;
  readonly actionCount: number;
  readonly menuCount: number;
  readonly hasConfirm: boolean;
}

export interface IosThreadHeaderPaneWidthInput {
  readonly contentPaneWidth: number;
  readonly auxiliaryPaneVisible: boolean;
  readonly supportsAuxiliaryPane: boolean;
  readonly usesNativeWorkspaceColumns: boolean;
  readonly nativeInspectorWidth: number;
  readonly auxiliaryPaneWidth: number | null;
}

function asciiAdvanceUnits(code: number): number | undefined {
  if (code < 0x20 || code > 0x7e) return undefined;
  return (ASCII_EM_HUNDREDTHS[code - 0x20] ?? 100) / 100;
}

function characterAdvanceUnits(character: string): number {
  const code = character.codePointAt(0) ?? 0;
  const ascii = asciiAdvanceUnits(code);
  if (ascii !== undefined) return ascii;

  if (code === 0x00b7 || code === 0x2018 || code === 0x2019) return 0.32;
  if (code === 0x201c || code === 0x201d) return 0.51;
  if (code === 0x2013) return 0.6;
  if (code === 0x2014) return 0.88;
  if (code === 0x2026) return ELLIPSIS_UNITS;

  if (EXTENDED_PICTOGRAPHIC.test(character)) return EMOJI_UNITS;

  // Fold accented Latin letters (e.g. é, ü, Å) to their ASCII base glyph width.
  const baseCode = character.normalize("NFD").codePointAt(0);
  if (baseCode !== undefined) {
    const baseAscii = asciiAdvanceUnits(baseCode);
    if (baseAscii !== undefined) return baseAscii;
  }

  return 1;
}

function leadingControlsWidth(buttonCount: number): number {
  const count = Math.max(0, Math.trunc(buttonCount));
  if (count === 0) return 0;
  return SINGLE_BUTTON_WIDTH + BUTTON_TO_TITLE_GAP + EXTRA_LEADING_BUTTON_WIDTH * (count - 1);
}

function trailingControlsWidth(buttonCount: number): number {
  const count = Math.max(0, Math.trunc(buttonCount));
  if (count === 0) return 0;
  const pillWidth =
    count === 1
      ? SINGLE_BUTTON_WIDTH
      : TWO_TRAILING_PILL_WIDTH + EXTRA_TRAILING_BUTTON_WIDTH * (count - 2);
  return pillWidth + TRAILING_TITLE_GAP;
}

// With a title menu UIKit collapses trailing items into More before it truncates either label.
// It sizes each label by its first line while still exposing the remainder after '\n' to accessibility.
function fitMenuLine(text: string, width: number, fontSize: number): string {
  if (text.length === 0) return text;
  const maxUnits = Math.max(0, width) / fontSize;
  const ellipsisBudget = maxUnits - ELLIPSIS_UNITS;
  const characters: string[] = [];
  let used = 0;
  let cut = 0;
  let lastClusterIsEmoji = false;
  let afterEmojiZwj = false;
  let pendingRegionalIndicator = false;
  let previousBaseDelta = 0;

  for (const character of text) {
    if (character === "\n") return text;
    characters.push(character);
    const code = character.codePointAt(0) ?? 0;

    let delta: number;
    if (character === ZWJ) {
      afterEmojiZwj = lastClusterIsEmoji;
      pendingRegionalIndicator = false;
      delta = 0;
    } else if (afterEmojiZwj && EXTENDED_PICTOGRAPHIC.test(character)) {
      afterEmojiZwj = false;
      pendingRegionalIndicator = false;
      lastClusterIsEmoji = true;
      delta = 0;
    } else if (code === COMBINING_ENCLOSING_KEYCAP) {
      afterEmojiZwj = false;
      pendingRegionalIndicator = false;
      delta = Math.max(0, EMOJI_UNITS - previousBaseDelta);
      previousBaseDelta = EMOJI_UNITS;
      lastClusterIsEmoji = true;
    } else if (ZERO_WIDTH_EXTENDER.test(character)) {
      afterEmojiZwj = false;
      delta = 0;
    } else if (REGIONAL_INDICATOR.test(character)) {
      afterEmojiZwj = false;
      delta = pendingRegionalIndicator ? 0 : EMOJI_UNITS;
      pendingRegionalIndicator = !pendingRegionalIndicator;
      lastClusterIsEmoji = true;
      previousBaseDelta = EMOJI_UNITS;
    } else {
      afterEmojiZwj = false;
      pendingRegionalIndicator = false;
      delta = characterAdvanceUnits(character);
      previousBaseDelta = delta;
      lastClusterIsEmoji = EXTENDED_PICTOGRAPHIC.test(character);
    }

    used += delta;
    if (used <= ellipsisBudget) {
      cut = characters.length;
    }
    if (used > maxUnits) {
      const end = graphemeCutIndex(characters, cut);
      const prefix = trimCutPrefix(characters.slice(0, end).join(""), characters[end] ?? "");
      return `${prefix}…\n${text.slice(prefix.length)}`;
    }
  }

  return text;
}

export function resolveIosThreadHeaderPaneWidth(input: IosThreadHeaderPaneWidthInput): number {
  if (!input.auxiliaryPaneVisible || !input.supportsAuxiliaryPane) {
    return Math.max(0, input.contentPaneWidth);
  }
  const inspectorWidth = input.usesNativeWorkspaceColumns
    ? input.nativeInspectorWidth
    : (input.auxiliaryPaneWidth ?? 0);
  return Math.max(0, input.contentPaneWidth - Math.max(0, inspectorWidth));
}

export function formatIosThreadMenuTitle(input: IosThreadMenuTitleInput): {
  readonly title: string;
  readonly subtitle: string;
} {
  const barMargins = input.paneWidth >= WIDE_BAR_THRESHOLD ? WIDE_BAR_MARGINS : NARROW_BAR_MARGINS;
  const availableWidth = Math.max(
    0,
    input.paneWidth -
      barMargins -
      leadingControlsWidth(input.leadingButtonCount) -
      trailingControlsWidth(input.trailingButtonCount),
  );
  const titleWidth = Math.max(0, availableWidth - TITLE_CHEVRON_WIDTH);
  const hasVisibleSubtitle =
    (input.nativeSubtitleSupported ?? true) && input.subtitle.trim().length > 0;
  const titleFontSize = hasVisibleSubtitle ? TITLE_WITH_SUBTITLE_FONT_SIZE : TITLE_ONLY_FONT_SIZE;
  const subtitleFontSize = input.subtitleAccent ? ACCENT_SUBTITLE_FONT_SIZE : SUBTITLE_FONT_SIZE;

  return {
    title: fitMenuLine(input.title, titleWidth, titleFontSize),
    subtitle: fitMenuLine(input.subtitle, availableWidth, subtitleFontSize),
  };
}

export function formatIosAppBarTitleMenu(input: IosAppBarTitleMenuInput): {
  readonly title: string;
  readonly subtitle: string;
} {
  const headerBackVisible =
    !input.hasClose &&
    !input.hasSplitBack &&
    !input.hasOpenInspectorOverview &&
    !input.listBeside &&
    !input.guardBack;
  const leadingButtonCount = input.hasClose
    ? 1
    : Number(headerBackVisible && !input.hasRootBack && input.canGoBack) +
      Number(input.hasLeadingAction) +
      Number(input.hasRootBack) +
      Number(input.hasSplitBack) +
      Number(input.hasSidebarToggle) +
      Number(input.hasCompose);
  const trailingButtonCount =
    Number(input.hasCloseInspector) +
    input.actionCount +
    input.menuCount +
    Number(input.hasConfirm);

  return formatIosThreadMenuTitle({
    title: input.title,
    subtitle: input.subtitle,
    paneWidth: input.paneWidth,
    leadingButtonCount,
    trailingButtonCount,
    subtitleAccent: input.subtitleAccent,
    nativeSubtitleSupported: input.nativeSubtitleSupported,
  });
}
