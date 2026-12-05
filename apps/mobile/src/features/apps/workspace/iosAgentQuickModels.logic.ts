/**
 * [INPUT]: Provider groups, favorite keys, the active model predicate, and option choices.
 * [OUTPUT]: Up to six quick-switch models for the iOS Agent sheet root and inline-segment eligibility.
 * [POS]: Pure presentation logic for the iOS composer model sheet root screen.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";

export const IOS_AGENT_QUICK_MODEL_LIMIT = 6;

export interface IosAgentQuickModelsResult {
  readonly models: ReadonlyArray<ModelOption>;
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
    if (displayed && !seen.has(displayed.key)) {
      if (picked.length < limit) {
        add(displayed);
      } else if (limit > 0) {
        const replaced = picked[limit - 1];
        if (replaced) seen.delete(replaced.key);
        picked[limit - 1] = displayed;
        seen.add(displayed.key);
      }
    }
  } else {
    add(displayed);
  }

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
    hasFavorites,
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
