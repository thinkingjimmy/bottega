/**
 * [INPUT]: Provider model option descriptors and the shared reasoning option rules.
 * [OUTPUT]: The options with dedicated reasoning and speed controls.
 * [POS]: Shared by the composer model trigger, reasoning panel, and footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  isReasoningControl,
  isReasoningSelect,
  serviceTierSpeed,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";

export function getModelPickerControls(descriptors: ReadonlyArray<ProviderOptionDescriptor>) {
  const speed =
    descriptors.find((option) => option.type === "select" && option.id === "serviceTier") ??
    descriptors.find((option) => option.type === "boolean" && option.id === "fastMode");
  const reasoning =
    descriptors.find((option) => option !== speed && isReasoningSelect(option)) ??
    descriptors.find(
      (option) => option !== speed && option.type === "boolean" && isReasoningControl(option),
    );
  return { speed, reasoning };
}

export function getResponseSpeed(
  speed: ProviderOptionDescriptor | undefined,
  selectValue: (descriptor: Extract<ProviderOptionDescriptor, { type: "select" }>) => string,
) {
  if (!speed) return null;
  if (speed.type === "boolean") return speed.currentValue === true ? "fast" : null;
  const selected = selectValue(speed);
  return serviceTierSpeed(speed.options.find((choice) => choice.id === selected));
}
