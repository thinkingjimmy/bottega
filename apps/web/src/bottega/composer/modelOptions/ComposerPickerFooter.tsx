/**
 * [INPUT]: The active model's option descriptors and selection handlers, and the web menu primitives.
 * [OUTPUT]: ComposerPickerFooter with the speed controls and the model options menu.
 * [POS]: The single-row footer below the reasoning panel in the composer model picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import { selectableProviderOptionChoices } from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { useRef, useState } from "react";

import { ComposerControl, ComposerControlIcon } from "~/components/chat/ComposerControl";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { FastBolt } from "~/components/chat/EffortGlyph";
import { type TraitsSelectionInput, useTraitsSelection } from "~/components/chat/TraitsPicker";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "~/components/ui/menu";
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
  "flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap px-2 text-muted-foreground text-xs outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground data-checked:bg-input/72 data-checked:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function SpeedSegment(props: {
  checked: boolean;
  label: string;
  speed?: string;
  description?: string | undefined;
  onPick: () => void;
}) {
  const speed = props.speed ?? props.label;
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
      {speed === "Fast" || speed === "Ultrafast" ? (
        <FastBolt ultra={speed === "Ultrafast"} />
      ) : null}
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
              label={choice.label}
              description={choice.description}
              onPick={() => traits.changeSelect(option, choice.id)}
            />
          ))
        : ([false, true] as const).map((value) => (
            <SpeedSegment
              key={String(value)}
              checked={(option.currentValue === true) === value}
              speed={value ? "Fast" : "Standard"}
              label={
                value
                  ? gt("Fast", { $context: "response speed" })
                  : gt("Standard", { $context: "response speed" })
              }
              onPick={() => traits.changeBoolean(option.id, value)}
            />
          ))}
    </div>
  );
}

function OptionChoices(props: {
  option: ModelSelectControl;
  closeOnClick: boolean;
  onPick: (value: string) => void;
}) {
  const gt = useGT();
  const { option } = props;
  return (
    <MenuRadioGroup aria-label={option.label} value={option.value} onValueChange={props.onPick}>
      {option.choices.map((choice) => (
        <MenuRadioItem key={choice.id} value={choice.id} closeOnClick={props.closeOnClick}>
          <span className="flex items-center gap-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="wrap-anywhere">{choice.label}</span>
              {choice.description ? (
                <span className="line-clamp-2 text-muted-foreground text-xs">
                  {choice.description}
                </span>
              ) : null}
            </span>
            {choice.isDefault ? (
              <span className="text-muted-foreground/70 text-xs">
                {gt("Default", { $context: "marks the default option" })}
              </span>
            ) : null}
            <MenuRadioItemIndicator />
          </span>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

function MoreModelOptions(props: {
  options: ReadonlyArray<ModelOptionControl>;
  traits: TraitsSelection;
}) {
  const gt = useGT();
  const label = gt("More model options");
  const popupRef = useRef<HTMLDivElement>(null);
  const [expandedOptionId, setExpandedOptionId] = useState<string | null>(null);
  const { options, traits } = props;
  const single = options.length === 1;

  return (
    <div className="ms-auto shrink-0">
      <Menu
        modal={false}
        onOpenChange={(open) => {
          if (!open) setExpandedOptionId(null);
        }}
        onOpenChangeComplete={(open) => {
          if (!open || !single) return;
          const checked = popupRef.current?.querySelector<HTMLElement>(
            '[role="menuitemradio"][aria-checked="true"]',
          );
          checked?.focus({ preventScroll: true });
          checked?.scrollIntoView({ block: "nearest" });
        }}
      >
        <MenuTrigger
          render={
            <ComposerControl
              className="size-7 p-0 data-popup-open:bg-accent data-popup-open:text-accent-foreground"
              aria-label={label}
              title={label}
            />
          }
        >
          <ComposerControlIcon icon={SlidersHorizontalIcon} />
        </MenuTrigger>
        <MenuPopup
          ref={popupRef}
          side="top"
          align="end"
          className="w-52"
          data-model-picker-option-menu
          {...composerFloatingLayerProps}
        >
          {options.map((option) => {
            if (option.type === "boolean") {
              return (
                <MenuCheckboxItem
                  key={option.id}
                  checked={option.currentValue === true}
                  onCheckedChange={(checked) => traits.changeBoolean(option.id, checked)}
                  variant="switch"
                  closeOnClick={false}
                >
                  <span className="wrap-anywhere">{option.label}</span>
                </MenuCheckboxItem>
              );
            }
            const expanded = expandedOptionId === option.id;
            return (
              <MenuGroup key={option.id}>
                {single ? (
                  <MenuGroupLabel>{option.label}</MenuGroupLabel>
                ) : (
                  <MenuItem
                    label={option.label}
                    aria-expanded={expanded}
                    closeOnClick={false}
                    onClick={() => setExpandedOptionId(expanded ? null : option.id)}
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
                    <span className="flex min-w-0 max-w-[45%] items-center gap-1 text-muted-foreground text-xs">
                      <span className="truncate">{traits.currentLabel(option)}</span>
                      <ChevronDownIcon
                        aria-hidden="true"
                        className={cn("size-3 shrink-0", expanded && "rotate-180")}
                      />
                    </span>
                  </MenuItem>
                )}
                {single || expanded ? (
                  <OptionChoices
                    option={option}
                    closeOnClick={single}
                    onPick={(value) => {
                      if (value !== option.value) traits.changeSelect(option, value);
                    }}
                  />
                ) : null}
              </MenuGroup>
            );
          })}
        </MenuPopup>
      </Menu>
    </div>
  );
}

function FooterControls({ input }: { input: TraitsSelectionInput }) {
  const traits = useTraitsSelection(input);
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

  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border/70 bg-muted/40 px-3 py-2">
      {hasSpeed ? <SpeedControl option={speedControl} traits={traits} /> : null}
      {options.length > 0 ? (
        <MoreModelOptions
          key={JSON.stringify([input.instanceId ?? input.provider, input.model])}
          options={options}
          traits={traits}
        />
      ) : null}
    </div>
  );
}

export function ComposerPickerFooter({ traits }: { traits: TraitsSelectionInput | null }) {
  return traits ? <FooterControls input={traits} /> : null;
}
