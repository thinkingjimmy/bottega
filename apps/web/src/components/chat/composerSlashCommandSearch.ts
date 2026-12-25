/**
 * [INPUT]: Composer slash actions, conversation commands, provider commands, and skills.
 * [OUTPUT]: Position-aware slash filtering and ranked query matches.
 * [POS]: Supplies options to both pointer and keyboard selection in the composer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { foldSearchText } from "@t3tools/shared/path";
import {
  insertRankedSearchResult,
  normalizeSearchQuery,
  scoreQueryMatch,
} from "@t3tools/shared/searchRanking";
// bottega: Keep `/btw` as a silent alias that resolves directly to `/side`.
import { isBtwSlashAliasQuery } from "@t3tools/client-runtime/bottega/composer-trigger-menu";

import type { ComposerCommandItem } from "./ComposerCommandMenu";
import { scoreProviderSkill } from "../../providerSkillSearch";

type SlashSearchItem = Extract<
  ComposerCommandItem,
  { type: "bottega-action" | "slash-command" | "provider-slash-command" | "skill" }
>;

/** Only skills, the model picker and /secret work inside a message. */
export function slashCommandItemsForPromptPosition(
  items: ReadonlyArray<SlashSearchItem>,
  isAtPromptStart: boolean,
): SlashSearchItem[] {
  if (isAtPromptStart) {
    return [...items];
  }
  return items.filter(
    (item) =>
      item.type === "skill" ||
      item.type === "bottega-action" ||
      (item.type === "slash-command" && (item.command === "model" || item.command === "secret")),
  );
}

function scoreSlashCommandItem(item: SlashSearchItem, query: string): number | null {
  if (item.type === "skill") {
    if (query === "skill") {
      return 0;
    }
    const skillQuery = query.startsWith("skill:") ? query.slice("skill:".length) : query;
    const skillScore = skillQuery ? scoreProviderSkill(item.skill, skillQuery) : 0;
    if (skillScore !== null) {
      return skillScore;
    }
    return "skill".startsWith(query) ? Number.MAX_SAFE_INTEGER : null;
  }

  const name = item.type === "provider-slash-command" ? item.command.name : item.command;
  const isExactName = name.normalize("NFC").toLowerCase() === query.normalize("NFC");
  const commandQuery = foldSearchText(query);
  // bottega: Typing `/btw` matches `/side` without duplicating a row in the menu.
  if (
    item.type === "slash-command" &&
    item.command === "side" &&
    isBtwSlashAliasQuery(commandQuery)
  ) {
    return 1;
  }
  const description = foldSearchText(item.description);

  const scores = [
    scoreQueryMatch({
      value: foldSearchText(name),
      query: commandQuery,
      // "/résumé" typed in full must rank above "/resume".
      exactBase: isExactName ? 0 : 1,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      fuzzyBase: 100,
      boundaryMarkers: ["-", "_", "/"],
    }),
    scoreQueryMatch({
      value: description,
      query: commandQuery,
      exactBase: 20,
      prefixBase: 22,
      boundaryBase: 24,
      includesBase: 26,
    }),
  ].filter((score): score is number => score !== null);

  if (scores.length === 0) {
    return null;
  }

  return Math.min(...scores);
}

export function searchSlashCommandItems(
  items: ReadonlyArray<SlashSearchItem>,
  query: string,
): SlashSearchItem[] {
  const normalizedQuery = normalizeSearchQuery(query, { trimLeadingPattern: /^\/+/ });
  if (!normalizedQuery) {
    return [...items];
  }

  const ranked: Array<{
    item: SlashSearchItem;
    score: number;
    tieBreaker: string;
  }> = [];

  for (const item of items) {
    const score = scoreSlashCommandItem(item, normalizedQuery);
    if (score === null) {
      continue;
    }

    insertRankedSearchResult(
      ranked,
      {
        item,
        score,
        tieBreaker:
          item.type === "bottega-action" || item.type === "slash-command"
            ? `0\u0000${item.command}`
            : item.type === "provider-slash-command"
              ? `1\u0000${item.command.name}\u0000${item.provider}`
              : `2\u0000${item.skill.name}\u0000${item.provider}`,
      },
      Number.POSITIVE_INFINITY,
    );
  }

  return ranked.map((entry) => entry.item);
}
