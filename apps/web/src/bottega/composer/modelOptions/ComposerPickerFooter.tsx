/**
 * [INPUT]: The active model's option descriptors and selection handlers, and the web menu primitives.
 * [OUTPUT]: ComposerPickerFooter with the speed controls and the model options that open in place.
 * [POS]: The footer below the reasoning panel in the composer model picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  selectableProviderOptionChoices,
  serviceTierSpeed,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { useId, useState } from "react";

import { ComposerControl, ComposerControlIcon } from "~/components/chat/ComposerControl";
import { FastBolt } from "~/components/chat/EffortGlyph";
import { type TraitsSelectionInput, useTraitsSelection } from "~/components/chat/TraitsPicker";
import { Switch } from "~/components/ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

import { getModelPickerControls } from "./modelPickerControls";

type TraitsSelection = ReturnType<typeof useTraitsSelection>;
type SelectOption = Extract<ProviderOptionDescriptor, { type: "select" }>;
type ModelSelectControl = SelectOption & {
  choices: ReturnType<typeof selectableProviderOptionChoices>;
  value: string;
};
type ModelOptionControl =
  | ModelSelectControl
  | Extract<ProviderOptionDescriptor, { type: "boolean" }>;

function modelOptionControl(
  option: ProviderOptionDescriptor,
  traits: TraitsSelection,
): ModelOptionControl {
  return option.type === "boolean"
    ? option
    : {
        ...option,
        choices: selectableProviderOptionChoices(option),
        value: traits.selectValue(option),
      };
}

const SPEED_SEGMENT =
  "flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap px-2 text-muted-foreground text-xs outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground data-checked:bg-input/72 data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset forced-colors:data-checked:outline-2 forced-colors:data-checked:outline-solid forced-colors:data-checked:-outline-offset-2 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-dashed forced-colors:focus-visible:-outline-offset-2 forced-colors:data-checked:focus-visible:outline-4 forced-colors:data-checked:focus-visible:outline-double forced-colors:data-checked:focus-visible:-outline-offset-4";

function SpeedSegment(props: {
  checked: boolean;
  label: string;
  speed: "fast" | "ultrafast" | null;
  description?: string | undefined;
  onPick: () => void;
}) {
  const { speed } = props;
  const buttonProps = {
    type: "button",
    role: "radio",
    "aria-checked": props.checked,
    "data-checked": props.checked || undefined,
    className: SPEED_SEGMENT,
    onClick: props.onPick,
  } as const;
  const content = (
    <>
      {speed ? <FastBolt ultra={speed === "ultrafast"} /> : null}
      {props.label}
    </>
  );
  if (!props.description) return <button {...buttonProps}>{content}</button>;
  return (
    <Tooltip>
      <TooltipTrigger render={<button {...buttonProps} />}>{content}</TooltipTrigger>
      <TooltipPopup side="top">{props.description}</TooltipPopup>
    </Tooltip>
  );
}

function SpeedControl({ option, traits }: { option: ModelOptionControl; traits: TraitsSelection }) {
  const gt = useGT();
  return (
    <div
      role="radiogroup"
      aria-label={option.label}
      className="flex min-w-0 overflow-x-auto rounded-lg bg-input/40 p-0.5 [scrollbar-width:none]"
    >
      {option.type === "select"
        ? option.choices.map((choice) => (
            <SpeedSegment
              key={choice.id}
              checked={choice.id === option.value}
              speed={serviceTierSpeed(choice)}
              label={choice.label}
              description={choice.description}
              onPick={() => traits.changeSelect(option, choice.id)}
            />
          ))
        : ([false, true] as const).map((value) => (
            <SpeedSegment
              key={String(value)}
              checked={(option.currentValue === true) === value}
              speed={value ? "fast" : null}
              label={
                value
                  ? gt({ context: "response speed" })`Fast`
                  : gt({ context: "response speed" })`Standard`
              }
              onPick={() => traits.changeBoolean(option.id, value)}
            />
          ))}
    </div>
  );
}

/** A choice list that opens under its row, so long option sets never leave the picker. */
function OptionChoiceList(props: { option: ModelSelectControl; onPick: (value: string) => void }) {
  const gt = useGT();
  const { option } = props;
  return (
    <div role="radiogroup" aria-label={option.label} className="flex flex-col pb-1.5">
      {option.choices.map((choice) => {
        const checked = choice.id === option.value;
        return (
          <button
            key={choice.id}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => props.onPick(choice.id)}
            className="flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-start text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cn("wrap-anywhere", checked && "font-medium")}>{choice.label}</span>
              {choice.description ? (
                <span className="line-clamp-2 text-muted-foreground">{choice.description}</span>
              ) : null}
            </span>
            {choice.isDefault ? (
              <span className="text-muted-foreground/70">
                {gt({ context: "marks the default option" })`Default`}
              </span>
            ) : null}
            <CheckIcon
              aria-hidden="true"
              className={cn("size-3.5 shrink-0", checked ? "opacity-100" : "opacity-0")}
            />
          </button>
        );
      })}
    </div>
  );
}

// Up to this many choices fit beside the label as segments; more open a list under the row.
const INLINE_SEGMENT_LIMIT = 3;

function ModelOptionRow(props: { option: ModelOptionControl; traits: TraitsSelection }) {
  const [open, setOpen] = useState(false);
  const { option, traits } = props;
  const row = "flex min-h-9 items-center gap-2 border-t border-border/60";
  if (option.type === "boolean") {
    return (
      <label className={cn(row, "cursor-pointer")}>
        <span className="min-w-0 flex-1 text-xs wrap-anywhere">{option.label}</span>
        <Switch
          checked={option.currentValue === true}
          onCheckedChange={(checked) => traits.changeBoolean(option.id, Boolean(checked))}
        />
      </label>
    );
  }
  const pick = (value: string) => {
    if (value !== option.value) traits.changeSelect(option, value);
  };
  if (option.choices.length <= INLINE_SEGMENT_LIMIT) {
    return (
      <div className={row}>
        <span className="min-w-0 flex-1 text-xs wrap-anywhere">{option.label}</span>
        <div
          role="radiogroup"
          aria-label={option.label}
          className="flex min-w-0 overflow-x-auto rounded-lg bg-input/40 p-0.5 [scrollbar-width:none]"
        >
          {option.choices.map((choice) => (
            <SpeedSegment
              key={choice.id}
              checked={choice.id === option.value}
              label={choice.label}
              speed={null}
              description={choice.description}
              onPick={() => pick(choice.id)}
            />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          row,
          "w-full cursor-pointer text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        )}
      >
        <span className="min-w-0 flex-1 text-xs wrap-anywhere">{option.label}</span>
        <span className="flex min-w-0 max-w-[45%] items-center gap-1 text-muted-foreground text-xs">
          <span className="truncate">{traits.currentLabel(option)}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("size-3 shrink-0 transition-transform", open && "rotate-180")}
          />
        </span>
      </button>
      {open ? (
        <OptionChoiceList
          option={option}
          onPick={(value) => {
            pick(value);
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function FooterControls({ input }: { input: TraitsSelectionInput }) {
  const gt = useGT();
  const traits = useTraitsSelection(input);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  if (traits.modelIsUnavailable) return null;
  const { speed, reasoning } = getModelPickerControls(traits.descriptors);
  const speedControl = speed ? modelOptionControl(speed, traits) : null;
  const hasSpeed =
    speedControl !== null && (speedControl.type === "boolean" || speedControl.choices.length > 0);
  const options = traits.descriptors
    .filter((option) => option !== speed && option !== reasoning)
    .map((option) => modelOptionControl(option, traits))
    .filter(
      (option) =>
        option.type === "boolean" || option.choices.some((choice) => choice.id !== option.value),
    );
  if (!hasSpeed && options.length === 0) return null;
  const moreLabel = gt`More model options`;

  return (
    <div className="flex shrink-0 flex-col border-t border-border/70 bg-muted/40 px-3">
      <div className="flex min-h-11 items-center gap-2 py-1.5">
        {hasSpeed ? (
          <>
            <span className="shrink-0 text-muted-foreground text-xs">{gt`Speed`}</span>
            <span className="flex-1" />
            <SpeedControl option={speedControl} traits={traits} />
          </>
        ) : (
          <span className="flex-1" />
        )}
        {options.length > 0 ? (
          <ComposerControl
            className={cn(
              "h-7 shrink-0 gap-0.5 px-1.5",
              moreOpen &&
                "bg-foreground text-background hover:bg-foreground/90 hover:text-background",
            )}
            aria-label={moreLabel}
            title={moreLabel}
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? moreId : undefined}
            data-model-picker-more
            onClick={() => setMoreOpen((value) => !value)}
          >
            <ComposerControlIcon icon={SlidersHorizontalIcon} />
            <ChevronDownIcon
              aria-hidden="true"
              className={cn("size-3 transition-transform", moreOpen && "rotate-180")}
            />
          </ComposerControl>
        ) : null}
      </div>
      {moreOpen ? (
        <div id={moreId} data-model-picker-option-menu className="max-h-48 overflow-y-auto">
          {options.map((option) => (
            <ModelOptionRow key={option.id} option={option} traits={traits} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ComposerPickerFooter({ traits }: { traits: TraitsSelectionInput | null }) {
  return traits ? <FooterControls input={traits} /> : null;
}
