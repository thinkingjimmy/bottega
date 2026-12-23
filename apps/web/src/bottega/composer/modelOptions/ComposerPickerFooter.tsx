/**
 * [INPUT]: The active model's option descriptors, selection handlers, and shared menu primitives.
 * [OUTPUT]: The model name for the effort control and its footer with switches, segments, and menus.
 * [POS]: Options below the reasoning slider in the composer model picker.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import {
  selectableProviderOptionChoices,
  serviceTierSpeed,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionChoice, ProviderOptionDescriptor } from "@t3tools/contracts/model";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, WorkflowIcon } from "~/bottega/icons";

import { getTriggerDisplayModelName } from "~/components/chat/providerIconUtils";
import { FastBolt } from "~/components/chat/EffortGlyph";
import { type TraitsSelectionInput, useTraitsSelection } from "~/components/chat/TraitsPicker";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { Switch } from "~/components/ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

import { getModelPickerControls } from "./modelPickerControls";

const ROW =
  "flex min-h-9 items-center justify-between gap-2.5 border-t border-border/60 px-3 py-1 text-xs text-muted-foreground first:min-h-10.5 first:border-t-0";
const SEGMENT =
  "flex h-6 min-w-12.5 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs outline-none transition-colors hover:text-foreground data-checked:bg-popover data-checked:font-medium data-checked:text-foreground data-checked:shadow-xs dark:data-checked:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none forced-colors:data-checked:outline-2 forced-colors:data-checked:outline-solid forced-colors:data-checked:-outline-offset-2";

export function ModelPickerSubject({ traits }: { traits: TraitsSelectionInput }) {
  const model = traits.models.find((item) => item.slug === traits.model);
  return (
    <span className="ms-auto hidden min-w-0 truncate text-muted-foreground group-has-data-[other-model]/model-picker:inline">
      {model ? getTriggerDisplayModelName(model, traits.provider) : traits.model} ·
    </span>
  );
}

function ChoiceControl({
  label,
  choices,
  value,
  onPick,
  speed,
}: {
  label: string;
  choices: ReadonlyArray<ProviderOptionChoice>;
  value: string;
  onPick: (value: string) => void;
  speed: boolean;
}) {
  const gt = useGT();
  if (!choices.length || (!speed && choices.every((choice) => choice.id === value))) return null;
  const current = choices.find((choice) => choice.id === value)?.label ?? value;
  const inline =
    choices.length <= 3 &&
    (speed || choices.reduce((total, choice) => total + choice.label.length, 0) <= 18);

  return (
    <div className={ROW}>
      <span className="min-w-0 wrap-anywhere">{label}</span>
      {inline ? (
        <RadioGroup
          aria-label={label}
          value={value}
          onValueChange={onPick}
          className="flex min-w-0 max-w-4/5 overflow-x-auto rounded-full bg-foreground/[0.055] p-0.5 [scrollbar-width:none] dark:bg-foreground/10"
        >
          {choices.map((choice) => {
            const bolt = speed && serviceTierSpeed(choice);
            const segment = (
              <Radio.Root key={choice.id} value={choice.id} className={SEGMENT}>
                {bolt ? <FastBolt ultra={bolt === "ultrafast"} /> : null}
                {choice.label}
              </Radio.Root>
            );
            return choice.description ? (
              <Tooltip key={choice.id}>
                <TooltipTrigger render={segment} />
                <TooltipPopup side="top">{choice.description}</TooltipPopup>
              </Tooltip>
            ) : (
              segment
            );
          })}
        </RadioGroup>
      ) : (
        <Menu modal={false}>
          <MenuTrigger
            aria-label={`${label}: ${current}`}
            render={
              <Button variant="ghost" size="compact" className="group -me-1 min-w-0 max-w-2/3" />
            }
          >
            <span className="truncate">{current}</span>
            <ChevronDownIcon
              aria-hidden="true"
              className="size-3 shrink-0 text-muted-foreground transition-transform group-data-popup-open:rotate-180 motion-reduce:transition-none"
            />
          </MenuTrigger>
          <MenuPopup
            data-model-picker-option-menu
            side="top"
            align="end"
            className="max-w-72 [&>div]:max-h-[min(18rem,var(--available-height))]"
          >
            <MenuRadioGroup aria-label={label} value={value} onValueChange={onPick}>
              {choices.map((choice) => (
                <MenuRadioItem key={choice.id} value={choice.id} closeOnClick>
                  <span className="flex items-center gap-2 text-xs">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="wrap-anywhere">{choice.label}</span>
                      {choice.description ? (
                        <span className="line-clamp-2 text-muted-foreground">
                          {choice.description}
                        </span>
                      ) : null}
                    </span>
                    {choice.isDefault ? (
                      <span className="text-muted-foreground/70">{gt({
                        context: "marks the default option",
                      })`Default`}</span>
                    ) : null}
                    <CheckIcon
                      aria-hidden="true"
                      className={cn("size-3.5 shrink-0", choice.id !== value && "invisible")}
                    />
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}

function ModelOptionRow({
  option,
  traits,
  speed = false,
}: {
  option: ProviderOptionDescriptor;
  traits: ReturnType<typeof useTraitsSelection>;
  speed?: boolean;
}) {
  const gt = useGT();
  const label = speed ? gt`Response speed` : option.label;
  if (option.type === "select") {
    return (
      <ChoiceControl
        label={label}
        choices={selectableProviderOptionChoices(option)}
        value={traits.selectValue(option)}
        onPick={(value) => traits.changeSelect(option, value)}
        speed={speed}
      />
    );
  }
  if (speed) {
    return (
      <ChoiceControl
        label={label}
        choices={[
          { id: "standard", label: gt({ context: "response speed" })`Standard` },
          { id: "fast", label: gt({ context: "response speed" })`Fast` },
        ]}
        value={option.currentValue === true ? "fast" : "standard"}
        onPick={(value) => traits.changeBoolean(option.id, value === "fast")}
        speed
      />
    );
  }
  return (
    <label className={cn(ROW, "cursor-pointer")}>
      <span className="flex min-w-0 items-center gap-1.5">
        {option.id === "ultracode" ? (
          <WorkflowIcon aria-hidden="true" className="size-3.5" />
        ) : null}
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </span>
      <Switch
        checked={option.currentValue === true}
        onCheckedChange={(checked) => traits.changeBoolean(option.id, checked)}
      />
    </label>
  );
}

function FooterControls({ input }: { input: TraitsSelectionInput }) {
  const traits = useTraitsSelection(input);
  if (traits.modelIsUnavailable) return null;
  const { speed, reasoning } = getModelPickerControls(traits.descriptors);
  return (
    <div className="max-h-31.5 shrink-0 overflow-y-auto overscroll-contain border-t border-border/70 bg-muted/40 empty:hidden">
      {speed ? <ModelOptionRow option={speed} traits={traits} speed /> : null}
      {traits.descriptors.map((option) =>
        option === speed || option === reasoning ? null : (
          <ModelOptionRow key={option.id} option={option} traits={traits} />
        ),
      )}
    </div>
  );
}

export function ComposerPickerFooter({ traits }: { traits: TraitsSelectionInput | null }) {
  return traits ? <FooterControls input={traits} /> : null;
}
