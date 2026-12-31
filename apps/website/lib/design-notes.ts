/**
 * [INPUT]: Localized design notes, category definitions, and the dates and times of the sample conversation.
 * [OUTPUT]: Picker playback, shared category helpers, cover illustrations, and sample conversation indexes.
 * [POS]: Example content and filter metadata for the Design Details page.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale, SiteCatalog } from "./i18n";

type Notes = SiteCatalog["designNotes"];

const DESIGN_NOTE_CATEGORIES = ["composer", "reading"] as const;

export type DesignNoteCategory = (typeof DESIGN_NOTE_CATEGORIES)[number];
export type DesignNoteFilter = "all" | DesignNoteCategory;
export type DesignNoteId = "model-picker" | "prompt-stash" | "image-stack" | "thread-directory";

export type ComparisonSide = "original" | "bottega";

export function modelPickerSide(seconds: number, selected?: ComparisonSide): ComparisonSide {
  // The lower panel starts tracing the Bottega path at 3.6s in both portrait clips.
  return selected ?? (seconds < 3.6 ? "original" : "bottega");
}

interface DesignNoteItem {
  readonly id: DesignNoteId;
  readonly category: DesignNoteCategory;
}

export const DESIGN_NOTE_ITEMS: readonly DesignNoteItem[] = [
  { id: "model-picker", category: "composer" },
  { id: "prompt-stash", category: "composer" },
  { id: "image-stack", category: "reading" },
  { id: "thread-directory", category: "reading" },
];

function isDesignNoteCategory(value: string): value is DesignNoteCategory {
  return (DESIGN_NOTE_CATEGORIES as readonly string[]).includes(value);
}

export function parseDesignNoteFilter(value: string | null | undefined): DesignNoteFilter {
  if (!value) return "all";
  return isDesignNoteCategory(value) ? value : "all";
}

export function countDesignNotesByCategory(
  items: readonly Pick<DesignNoteItem, "category">[],
): Record<DesignNoteFilter, number> {
  const counts: Record<DesignNoteFilter, number> = {
    all: items.length,
    composer: 0,
    reading: 0,
  };
  for (const item of items) {
    counts[item.category] += 1;
  }
  return counts;
}

export function getActiveDesignNoteCategories(
  items: readonly Pick<DesignNoteItem, "category">[],
): DesignNoteCategory[] {
  const counts = countDesignNotesByCategory(items);
  return DESIGN_NOTE_CATEGORIES.filter((category) => counts[category] > 0);
}

export function filterDesignNoteIds<T extends Pick<DesignNoteItem, "id" | "category">>(
  items: readonly T[],
  filter: DesignNoteFilter,
): T["id"][] {
  if (filter === "all") return items.map((item) => item.id);
  return items.filter((item) => item.category === filter).map((item) => item.id);
}

export function categoryForDesignNoteHash(
  hash: string,
  items: readonly Pick<DesignNoteItem, "id" | "category">[] = DESIGN_NOTE_ITEMS,
): DesignNoteCategory | null {
  const id = hash.replace(/^#/, "");
  if (!id) return null;
  return items.find((item) => item.id === id)?.category ?? null;
}

export function coverImages(copy: Notes["imageStack"]["demo"]) {
  return [
    { src: "/blog/how-i-build-with-bottega.jpg", alt: copy.tools },
    { src: "/blog/why-i-built-bottega.jpg", alt: copy.paper },
  ];
}

export interface DirectoryTurn {
  time: string;
  question: string;
  answer: string;
  images?: ReturnType<typeof coverImages>;
}

export interface DirectoryDay {
  date: string;
  weekdayDate: string;
  fullDate: string;
  turns: DirectoryTurn[];
}

export interface DirectoryMark {
  day: DirectoryDay;
  turns: DirectoryTurn[];
  grouped: boolean;
}

export function directorySnapshot(days: DirectoryDay[]) {
  const today = days.length - 1;
  const flat = days.flatMap((day) =>
    day.turns.map((turn) => ({ day, turns: [turn], grouped: false })),
  );
  const daily = [
    ...days.slice(0, today).map((day) => ({ day, turns: day.turns, grouped: true })),
    ...flat.filter((mark) => mark.day === days[today]),
  ];
  const highlight = flat.find((mark) => mark.turns[0].images) ?? flat[Math.floor(flat.length / 2)];
  return { flat, daily, highlight: highlight.turns[0] };
}

function turn(time: string, [question, answer]: readonly [string, string]): DirectoryTurn {
  return { time, question, answer };
}

export function directoryDays(locale: Locale, { imageStack, threadDirectory }: Notes) {
  const copy = threadDirectory.messages;
  const cover = imageStack.demo;
  const weekday = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  });
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });

  function day(date: string, turns: DirectoryTurn[]): DirectoryDay {
    const timestamp = Date.parse(date);
    return {
      date,
      weekdayDate: weekday.format(timestamp),
      fullDate: full.format(timestamp),
      turns,
    };
  }

  return [
    day("2026-12-12", [
      turn("09:25", copy.illustrate),
      turn("10:08", copy.background),
      turn("13:47", copy.compass),
      turn("14:55", copy.simplify),
      turn("18:04", copy.landscape),
    ]),
    day("2026-12-16", [
      turn("09:12", copy.compare),
      turn("09:48", copy.thumbnail),
      {
        time: "11:26",
        question: cover.question,
        answer: copy.coverAnswer,
        images: coverImages(cover),
      },
      turn("14:03", copy.title),
      turn("16:40", copy.choice),
    ]),
    day("2026-12-19", [
      turn("08:42", copy.mobile),
      turn("09:27", copy.share),
      turn("16:21", copy.publish),
    ]),
  ];
}
