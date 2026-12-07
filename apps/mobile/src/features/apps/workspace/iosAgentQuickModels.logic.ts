/**
 * [INPUT]: Provider groups, favorite keys, the active model predicate, option choices, and header tab labels.
 * [OUTPUT]: Up to six quick-switch models, inline-segment eligibility, and compact header tab width for the iOS Agent sheet.
 * [POS]: Pure presentation logic for the iOS composer model sheet root screen.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";

export const IOS_AGENT_QUICK_MODEL_LIMIT = 6;

export interface IosAgentQuickModelsResult {
  readonly models: ReadonlyArray<ModelOption>;
  readonly currentUnfavorited: ModelOption | null;
  readonly hasFavorites: boolean;
  readonly totalCount: number;
}

function selectableGroupModels(group: ProviderGroup): ReadonlyArray<ModelOption> {
  const unavailableSubProviders = new Set(
    group.subProviders
      ?.filter((source) => source.unavailableReason !== undefined)
      .map((source) => source.name),
  );
  return group.models.filter(
    (model) =>
      !model.isUnavailable && !model.isHidden && !unavailableSubProviders.has(model.subtitle),
  );
}

export function selectIosAgentQuickModels(input: {
  readonly providerGroups: ReadonlyArray<ProviderGroup>;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly isDisplayed: (option: ModelOption) => boolean;
  readonly limit?: number;
}): IosAgentQuickModelsResult {
  const limit = input.limit ?? IOS_AGENT_QUICK_MODEL_LIMIT;
  const selectableByGroup = input.providerGroups
    .map(selectableGroupModels)
    .filter((models) => models.length > 0);
  const allSelectable = selectableByGroup.flat();
  const displayed = allSelectable.find(input.isDisplayed) ?? null;
  const favorites = allSelectable.filter((model) => input.favoriteKeys.has(model.key));
  const hasFavorites = favorites.length > 0;
  const totalCount = allSelectable.filter(
    (model) => !model.isLegacy || input.isDisplayed(model) || input.favoriteKeys.has(model.key),
  ).length;

  const picked: ModelOption[] = [];
  const seen = new Set<string>();
  const add = (model: ModelOption | null | undefined) => {
    if (!model || seen.has(model.key) || picked.length >= limit) return;
    seen.add(model.key);
    picked.push(model);
  };

  if (hasFavorites) {
    for (const model of favorites) add(model);
    if (
      displayed &&
      input.favoriteKeys.has(displayed.key) &&
      !seen.has(displayed.key) &&
      limit > 0
    ) {
      const replaced = picked[limit - 1];
      if (replaced) seen.delete(replaced.key);
      picked[limit - 1] = displayed;
      seen.add(displayed.key);
    }
    return {
      models: picked,
      currentUnfavorited: displayed && !input.favoriteKeys.has(displayed.key) ? displayed : null,
      hasFavorites: true,
      totalCount,
    };
  }

  add(displayed);

  for (const model of allSelectable) {
    if (model.isDefault && !model.isLegacy) add(model);
  }

  // Round-robin remaining non-legacy models across providers so each enabled provider stays represented.
  const nonLegacyByGroup = selectableByGroup.map((models) =>
    models.filter((model) => !model.isLegacy && !seen.has(model.key)),
  );
  let depth = 0;
  while (picked.length < limit) {
    let progressed = false;
    for (const groupModels of nonLegacyByGroup) {
      const candidate = groupModels[depth];
      if (candidate) {
        add(candidate);
        progressed = true;
      }
    }
    if (!progressed) break;
    depth += 1;
  }

  for (const model of allSelectable) add(model);

  return {
    models: picked,
    currentUnfavorited: null,
    hasFavorites: false,
    totalCount,
  };
}

/**
 * Only render a select option as an inline segmented control beside its label when
 * the choice labels are few and short enough to stay legible without truncation.
 */
export function canUseInlineSegmentedOption(
  choices: ReadonlyArray<{ readonly label: string }>,
  promptControlled: boolean,
): boolean {
  if (promptControlled || choices.length < 2 || choices.length > 4) return false;
  let totalChars = 0;
  for (const choice of choices) {
    const length = choice.label.trim().length;
    if (length === 0 || length > 9) return false;
    totalChars += length;
  }
  return totalChars <= 24;
}

const IOS_AGENT_HEADER_TABS_MIN_WIDTH = 156;
const IOS_AGENT_HEADER_TABS_MAX_WIDTH = 224;

function visualTextUnits(label: string): number {
  let units = 0;
  for (const char of label.trim()) {
    const code = char.codePointAt(0) ?? 0;
    if (char === " ") units += 0.5;
    else if (code >= 0x2e80) units += 2;
    else units += 1;
  }
  return units;
}

/**
 * Sizes the two-segment navigation-bar control from its widest label so short titles
 * stay compact while labels with a usage percentage still avoid truncation.
 */
export function resolveIosAgentHeaderTabsWidth(modelsLabel: string, usageLabel: string): number {
  const maxUnits = Math.max(visualTextUnits(modelsLabel), visualTextUnits(usageLabel));
  const totalWidth = Math.ceil(maxUnits * 7.5 + 36) * 2;
  return Math.max(
    IOS_AGENT_HEADER_TABS_MIN_WIDTH,
    Math.min(IOS_AGENT_HEADER_TABS_MAX_WIDTH, totalWidth),
  );
}
