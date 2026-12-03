/**
 * [INPUT]: Model option descriptors, the shared reasoning role, and model selection state.
 * [OUTPUT]: The composer trigger's effort display and the model picker's docked controls.
 * [POS]: Connects the model picker to the reasoning slider and the footer.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  buildTraitsTriggerDisplay,
  getDescriptorStringValue,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import type { EffortDisplay } from "@t3tools/contracts/settings";
import { getProviderOptionCurrentLabel } from "@t3tools/shared/model";
import { msg, T, useGT, useMessages } from "gt-react";
import { WorkflowIcon } from "lucide-react";
import type { ReactNode } from "react";
// bottega: Reasoning levels show as one stepped slider.
import { ReasoningSlider } from "~/bottega/composer/ReasoningSlider";
// bottega: The slider and footer share the same option roles.
import { getModelPickerControls } from "~/bottega/composer/modelOptions/modelPickerControls";

import { m, type MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import type { ComposerControlSize } from "./ComposerControl";
import { EffortGlyph, FastBolt, resolveEffortGlyph } from "./EffortGlyph";
import {
  getTraitsSectionVisibility,
  type TraitsSelectionInput,
  ULTRATHINK_IN_BODY_NOTE,
  useTraitsSelection,
} from "./TraitsPicker";

/**
 * What the model trigger shows after the model name: the effort word (or bars, per the
 * Appearance setting), a bolt for Fast, a workflow icon for Ultracode, and other traits such as a
 * context window.
 */
export function describeComposerEffort(
  traits: TraitsSelectionInput | null,
  effortDisplay: EffortDisplay,
  size: ComposerControlSize,
  resolve: MessageResolver = m,
): { suffix: ReactNode; detail: string | null } {
  if (!traits) return { suffix: null, detail: null };
  const visibility = getTraitsSectionVisibility({ ...traits, resolve });
  if (!visibility.hasAnyControls) return { suffix: null, detail: null };
  const modelSelection =
    traits.instanceId && traits.model
      ? { instanceId: traits.instanceId, model: traits.model, options: traits.modelOptions ?? [] }
      : null;
  const primary = visibility.primarySelectDescriptor;
  const display = buildTraitsTriggerDisplay(
    {
      descriptors: visibility.descriptors,
      primarySelectDescriptorId: primary?.id ?? null,
      ultrathinkPromptControlled: visibility.ultrathinkPromptControlled,
      modelSelection,
      reportedModelSelection: traits.reportedModelSelection,
    },
    resolve,
  );
  // bottega: The trigger reports the same reasoning option that the slider edits.
  const { reasoning } = getModelPickerControls(visibility.descriptors);
  const ultrathink = visibility.ultrathinkPromptControlled && reasoning === primary;
  const glyph =
    reasoning?.type === "select"
      ? resolveEffortGlyph(
          reasoning,
          ultrathink
            ? "ultrathink"
            : getDescriptorStringValue(reasoning, modelSelection, traits.reportedModelSelection),
        )
      : null;
  // Workflow levels such as Ultracode always show their name; the setting names every level.
  const word = glyph
    ? (glyph.special ?? (effortDisplay === "label" ? glyph.label : null))
    : !reasoning
      ? null
      : reasoning.type === "boolean"
        ? reasoning.currentValue === true
          ? resolve(msg("{option} On", { option: reasoning.label }))
          : resolve(msg("{option} Off", { option: reasoning.label }))
        : ultrathink
          ? "Ultrathink"
          : (getProviderOptionCurrentLabel(
              reasoning,
              modelSelection,
              traits.reportedModelSelection,
            ) ?? (reasoning.id === "thinking" ? reasoning.label : null));
  const fast = display.speedLabel === "Fast" || display.speedLabel === "Ultrafast";
  // Agent options such as modes live in the picker; the trigger adds only the context window.
  const contextWindow =
    visibility.contextWindowDescriptor &&
    getProviderOptionCurrentLabel(
      visibility.contextWindowDescriptor,
      modelSelection,
      traits.reportedModelSelection,
    );
  if (!word && !glyph && !fast && !display.ultracode && !contextWindow)
    return { suffix: null, detail: display.label };
  return {
    detail: display.label,
    suffix: (
      <span
        className={cn(
          "flex shrink-0 items-center gap-1.5 text-muted-foreground group-hover/model-trigger:text-foreground group-data-pressed/model-trigger:text-foreground group-data-popup-open/model-trigger:text-foreground",
          // A word space after the model name: the regular trigger's gap is wider than one.
          size === "sm" && "-ms-0.5",
        )}
      >
        {word ? (
          // bottega: The reasoning label stays secondary while the model picker is hovered or open.
          <span
            data-composer-control-label
            className="max-w-24 truncate text-muted-foreground/70 dark:text-muted-foreground/85 contrast-more:text-muted-foreground"
          >
            {word}
          </span>
        ) : glyph ? (
          <EffortGlyph count={glyph.count} filled={glyph.filled} size={size} />
        ) : null}
        {fast ? <FastBolt ultra={display.speedLabel === "Ultrafast"} /> : null}
        {display.ultracode ? (
          <WorkflowIcon aria-hidden="true" data-composer-control-icon className="size-3" />
        ) : null}
        {contextWindow ? (
          <span
            // A label, so icon-only footers drop it; compacted rows drop it before the model.
            data-composer-control-label
            data-composer-secondary-trait
            className="max-w-24 truncate text-xs"
          >
            {contextWindow}
          </span>
        ) : null}
      </span>
    ),
  };
}

// bottega: The reasoning panel pads its content, so labels and notes carry no inset of their own.
const COLUMN_LABEL = "pt-1.5 pb-1 font-medium text-muted-foreground text-xs";

function EffortLevels(props: { traits: TraitsSelectionInput }) {
  const traits = useTraitsSelection(props.traits);
  // bottega: Reasoning follows the option roles shared with the footer.
  const { reasoning } = getModelPickerControls(traits.descriptors);
  if (traits.modelIsUnavailable) {
    return (
      <>
        {traits.descriptors.map((descriptor) => {
          const value = traits.currentLabel(descriptor);
          return value ? (
            <div key={descriptor.id}>
              <div className={COLUMN_LABEL}>{descriptor.label}</div>
              <div className="pb-1.5 text-muted-foreground/80 text-xs">{value}</div>
            </div>
          ) : null;
        })}
      </>
    );
  }
  if (!reasoning) return <NoEffortRow />;
  // Ultrathink in the prompt locks the levels.
  const locked = reasoning.id === traits.primarySelectDescriptor?.id && traits.ultrathinkInBodyText;
  return <EffortRows descriptor={reasoning} traits={traits} locked={locked} />;
}

type TraitsSelection = ReturnType<typeof useTraitsSelection>;

function EffortRows(props: {
  descriptor: ProviderOptionDescriptor;
  traits: TraitsSelection;
  locked: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { descriptor, traits } = props;
  // bottega: Reasoning is one stepped slider under the model list, named for what it is.
  const label = gt("Reasoning", { $context: "model option name" });
  if (descriptor.type === "boolean") {
    return (
      <ReasoningSlider
        label={label}
        options={[
          { id: "off", label: gt("Off", { $context: "option state" }) },
          { id: "on", label: gt("On", { $context: "option state" }) },
        ]}
        value={descriptor.currentValue === true ? "on" : "off"}
        onPick={(id) => traits.changeBoolean(descriptor.id, id === "on")}
      />
    );
  }
  const { locked } = props;
  // An "Ultrathink:" prefix selects a level the slider does not offer; none then shows selected.
  return (
    <>
      {locked ? (
        <div className="pb-1.5 text-muted-foreground/80 text-xs">
          {messages(ULTRATHINK_IN_BODY_NOTE)}
        </div>
      ) : null}
      <ReasoningSlider
        label={label}
        options={selectableProviderOptionChoices(descriptor)}
        value={traits.selectValue(descriptor)}
        disabled={locked}
        onPick={(id) => traits.changeSelect(descriptor, id)}
      />
    </>
  );
}

function NoEffortRow() {
  const gt = useGT();
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">
        {gt("Reasoning", { $context: "model option name" })}
      </span>
      <span className="text-muted-foreground/70">
        <T>No effort levels</T>
      </span>
    </div>
  );
}

/**
 * bottega: The model picker's reasoning panel under the model list. The slider names itself and
 * the selected level, so the panel adds no heading; other options sit in the footer.
 */
export function ComposerEffortColumn(props: { traits: TraitsSelectionInput | null }) {
  return (
    <div className="flex flex-col px-3 pt-2 pb-2.5">
      {props.traits ? <EffortLevels traits={props.traits} /> : <NoEffortRow />}
    </div>
  );
}

// bottega: Keep the footer export here for the composer entry point.
export { ComposerPickerFooter } from "~/bottega/composer/modelOptions/ComposerPickerFooter";
