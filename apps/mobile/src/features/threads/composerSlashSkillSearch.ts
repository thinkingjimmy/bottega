import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { providerSkillSearchText } from "@t3tools/client-runtime/providerSkills";
import { scoreQueryMatch } from "@t3tools/shared/searchRanking";

/** Lower is better; `null` when the skill does not match. */
export function scoreSlashSkillQuery(skill: ServerProviderSkill, query: string): number | null {
  if (!skill.enabled) return null;
  const normalizedQuery = providerSkillSearchText(query);
  const skillQuery =
    normalizedQuery === "skill"
      ? ""
      : normalizedQuery.startsWith("skill:")
        ? normalizedQuery.slice("skill:".length)
        : normalizedQuery;
  if (!skillQuery) return 0;
  return scoreSkillReferenceQuery(skill, skillQuery, false);
}

// bottega: Both suggestion menus rank names before descriptions. Only references allow fuzzy names.
export function scoreSkillReferenceQuery(
  skill: ServerProviderSkill,
  query: string,
  fuzzyNames = true,
): number | null {
  const normalizedQuery = providerSkillSearchText(query);
  const scores = [
    scoreQueryMatch({
      value: providerSkillSearchText(skill.name),
      query: normalizedQuery,
      exactBase: 0,
      prefixBase: 2,
      boundaryBase: 4,
      includesBase: 6,
      ...(fuzzyNames ? { fuzzyBase: 100 } : {}),
      boundaryMarkers: ["-", "_", "/"],
    }),
    scoreQueryMatch({
      value: providerSkillSearchText(skill.displayName),
      query: normalizedQuery,
      exactBase: 1,
      prefixBase: 3,
      boundaryBase: 5,
      includesBase: 7,
      ...(fuzzyNames ? { fuzzyBase: 110 } : {}),
    }),
    scoreQueryMatch({
      value: providerSkillSearchText(skill.shortDescription),
      query: normalizedQuery,
      exactBase: 20,
      prefixBase: 22,
      boundaryBase: 24,
      includesBase: 26,
    }),
    scoreQueryMatch({
      value: providerSkillSearchText(skill.description),
      query: normalizedQuery,
      exactBase: 30,
      prefixBase: 32,
      boundaryBase: 34,
      includesBase: 36,
    }),
  ].filter((score): score is number => score !== null);
  return scores.length > 0 ? Math.min(...scores) : null;
}
