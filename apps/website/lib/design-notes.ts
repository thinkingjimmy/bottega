/**
 * [INPUT]: Localized design notes and the dates and times of the sample conversation.
 * [OUTPUT]: Shared cover illustrations and the two indexes into the same sample conversation.
 * [POS]: Example content for the image stack and thread directory on Design Details.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Locale, SiteCatalog } from "./i18n";

type Notes = SiteCatalog["designNotes"];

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
  shortDate: string;
  weekdayDate: string;
  fullDate: string;
  turns: DirectoryTurn[];
}

export interface DirectoryMark {
  day: DirectoryDay;
  turns: DirectoryTurn[];
  grouped: boolean;
}

export function directorySnapshot(days: DirectoryDay[], today: number) {
  const flat = days
    .slice(0, today + 1)
    .flatMap((day) => day.turns.map((turn) => ({ day, turns: [turn], grouped: false })));
  const daily = [
    ...days.slice(0, today).map((day) => ({ day, turns: day.turns, grouped: true })),
    ...flat.filter((mark) => mark.day === days[today]),
  ];
  // Keep the cover question selected as its individual mark folds into Wednesday.
  const highlight = flat.find((mark) => mark.turns[0].images) ?? flat[Math.floor(flat.length / 2)];
  return { flat, daily, highlight: highlight.turns[0] };
}

function turn(time: string, [question, answer]: readonly [string, string]): DirectoryTurn {
  return { time, question, answer };
}

export function directoryDays(locale: Locale, { imageStack, threadDirectory }: Notes) {
  const copy = threadDirectory.messages;
  const cover = imageStack.demo;
  const options = { month: "short", day: "numeric", timeZone: "UTC" } as const;
  const short = new Intl.DateTimeFormat(locale, options);
  const weekday = new Intl.DateTimeFormat(locale, { ...options, weekday: "short" });
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });

  function day(date: string, turns: DirectoryTurn[]): DirectoryDay {
    const timestamp = Date.parse(date);
    return {
      date,
      shortDate: short.format(timestamp),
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
