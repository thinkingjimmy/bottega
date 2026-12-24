/**
 * [INPUT]: Provider groups, favorite keys, active model predicate, option descriptors, and header tab labels.
 * [OUTPUT]: Quick-switch models, localized model-option labels, and compact header tab width for the iOS Agent sheet.
 * [POS]: Pure presentation logic for the iOS composer model sheet root screen.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isReasoningControl, isReasoningSelect } from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../../i18n/messages";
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

const REASONING_LEVEL_LABELS = {
  default: msg`Default`,
  none: msg({ context: "reasoning level" })`None`,
  off: msg({ context: "reasoning level" })`Off`,
  minimal: msg({ context: "reasoning level" })`Minimal`,
  low: msg({ context: "reasoning level" })`Low`,
  medium: msg({ context: "reasoning level" })`Medium`,
  high: msg({ context: "reasoning level" })`High`,
  extra: msg({ context: "reasoning level" })`Extra`,
  xhigh: msg({ context: "reasoning level" })`Extra High`,
  extrahigh: msg({ context: "reasoning level" })`Extra High`,
  max: msg({ context: "reasoning level" })`Max`,
  ultra: msg({ context: "reasoning level" })`Ultra`,
} as const;

const SPEED_TIER_LABELS = {
  default: msg({ context: "response speed" })`Standard`,
  standard: msg({ context: "response speed" })`Standard`,
  fast: msg({ context: "response speed" })`Fast`,
  ultrafast: msg`Ultrafast`,
} as const;

function normalizeOptionToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

/**
 * Unifies reasoning/thinking titles across providers and localizes built-in option names
 * while leaving custom or unknown provider options intact.
 */
export function localizeIosAgentOptionLabel(
  descriptor: ProviderOptionDescriptor,
  resolve: MessageResolver = mSource,
): string {
  if (isReasoningSelect(descriptor)) {
    return resolve(msg`Reasoning strength`);
  }
  if (descriptor.type === "boolean" && isReasoningControl(descriptor)) {
    return resolve(msg({ context: "model option name" })`Reasoning`);
  }
  if (descriptor.id === "serviceTier") {
    return resolve(msg`Speed`);
  }
  if (descriptor.id === "fastMode") {
    return resolve(msg({ context: "model option name" })`Fast Mode`);
  }
  if (descriptor.id === "contextWindow") {
    return resolve(msg`Context window`);
  }
  if (descriptor.role === "mode" && normalizeOptionToken(descriptor.label) === "mode") {
    return resolve(msg({ context: "agent session mode setting" })`Mode`);
  }
  return descriptor.label;
}

/**
 * Localizes standard reasoning and speed choice labels when the provider reports a known
 * English token, preserving custom or descriptive labels as reported.
 */
export function localizeIosAgentOptionChoiceLabel(
  descriptor: ProviderOptionDescriptor,
  choice: { readonly id: string; readonly label: string },
  resolve: MessageResolver = mSource,
): string {
  const token = normalizeOptionToken(choice.label);
  if (isReasoningSelect(descriptor)) {
    const message = REASONING_LEVEL_LABELS[token as keyof typeof REASONING_LEVEL_LABELS];
    if (message !== undefined) return resolve(message);
    return choice.label;
  }
  if (descriptor.id === "serviceTier") {
    const message = SPEED_TIER_LABELS[token as keyof typeof SPEED_TIER_LABELS];
    if (message !== undefined) return resolve(message);
    return choice.label;
  }
  return choice.label;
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
