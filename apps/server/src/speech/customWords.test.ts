import { expect, it } from "vite-plus/test";
import {
  applySpeechAliases,
  makeSpeechTextCorrector,
  normalizeSpeechCustomWords,
} from "./customWords.ts";

it("refuses duplicate terms case-insensitively and drops blank or overlong entries", () => {
  const normalized = normalizeSpeechCustomWords([
    { term: "Bottega", aliases: [] },
    { term: "  bottega  ", aliases: [] },
    { term: "   ", aliases: [] },
    { term: "x".repeat(51), aliases: [] },
    { term: "Cursor", aliases: ["cursor", "CURSOR "] },
  ]);
  expect(normalized.terms).toEqual(["Bottega", "Cursor"]);
  expect(
    normalized.spellings.filter((entry) => entry.term === "Cursor").map((entry) => entry.spelling),
  ).toEqual(["Cursor"]);
});

it("caps the dictionary at 100 terms and the aliases at 8", () => {
  const normalized = normalizeSpeechCustomWords([
    {
      term: "term",
      aliases: Array.from({ length: 12 }, (_, index) => `alias-${index}`),
    },
    ...Array.from({ length: 120 }, (_, index) => ({ term: `word-${index}`, aliases: [] })),
  ]);
  expect(normalized.terms.length).toBe(100);
  expect(
    normalized.spellings.filter((entry) => entry.term === "term" && entry.spelling !== "term")
      .length,
  ).toBe(8);
});

it("rewrites an alias to its preferred spelling without touching other words", () => {
  const corrected = applySpeechAliases("open botega and then bottega please", [
    { term: "Bottega", aliases: ["botega"] },
  ]);
  expect(corrected).toBe("open Bottega and then Bottega please");
});

it("corrects a close misspelling of a custom word and preserves the case", () => {
  const correct = makeSpeechTextCorrector(["Bottega"]);
  expect(correct("let us open bottegga now")).toBe("let us open Bottega now");
  expect(correct("BOTTEGGA")).toBe("BOTTEGA");
});

it("corrects each streaming partial the same as a fresh corrector would", () => {
  const words = ["GitHub", "Kubernetes"];
  const partials = [
    "git",
    "git hub",
    "git hubs",
    "Git hub's",
    "git hub's kuber",
    "GIT HUB kubernetis",
    "git hub's kubernetis, git",
  ];
  const reused = makeSpeechTextCorrector(words);
  for (const text of partials) {
    expect(reused(text)).toBe(makeSpeechTextCorrector(words)(text));
  }
  expect(reused("git hub's kubernetis")).toBe("GitHub's Kubernetes");
});

it("prefers the longest exact match while keeping shorter fuzzy ties", () => {
  const correct = (terms: readonly string[], text: string) =>
    makeSpeechTextCorrector(
      terms,
      terms.map((term) => ({ term, aliases: [] })),
    )(text);

  expect(correct(["GitHub", "GitHub Actions"], "git hub actions")).toBe("GitHub Actions");
  expect(correct(["T3", "T3 Code"], "t 3 codex")).toBe("T3 codex");
  expect(correct(["PostgreSQL"], "postgres is fast")).toBe("PostgreSQL is fast");
});
