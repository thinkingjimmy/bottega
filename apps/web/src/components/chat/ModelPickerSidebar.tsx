import { Toolbar } from "@base-ui/react/toolbar";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { memo, type Dispatch, type SetStateAction, useLayoutEffect, useRef, useState } from "react";
import { msg, T, useMessages } from "gt-react";
// bottega: Use the sidebar icon set.
import { StarIcon } from "~/bottega/icons";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import type { MessageResolver } from "../../i18n/messages";
import { shouldShowInstanceBadge, type ProviderInstanceEntry } from "../../providerInstances";
// bottega: Keep provider eligibility and tooltip text in one place for both layouts.
import {
  modelPickerProviderStatus,
  type ModelPickerProviderProps,
} from "~/bottega/composer/modelOptions/modelPickerProviders";

const PICKER_TOOLTIP_SIDE = "left" as const;
const PICKER_TOOLTIP_SIDE_OFFSET = 8;

const ModelPickerSidebarItem = memo(function ModelPickerSidebarItem(props: {
  entry: ProviderInstanceEntry;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  badgeText: string | undefined;
  selected: boolean;
  hovered: boolean;
  disabledInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  selectableUnavailableInstanceIds: ReadonlySet<ProviderInstanceId> | undefined;
  getDisabledInstanceTooltip: ((entry: ProviderInstanceEntry) => string) | undefined;
  messageResolver: MessageResolver;
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  setHoveredInstanceId: Dispatch<SetStateAction<ProviderInstanceId | null>>;
  // bottega: The docked picker's row layout reaches the memoized item through these three.
  horizontal: boolean;
  buttonClassName: string;
  tooltipSide: "top" | typeof PICKER_TOOLTIP_SIDE;
}) {
  // bottega: Both layouts allow setup and enforce locked threads in the same way.
  const { isDisabled, tooltip } = modelPickerProviderStatus(
    props.entry,
    props,
    props.messageResolver,
  );
  const showInstanceBadge = shouldShowInstanceBadge(props.entry, props.instanceEntries);

  const button = (
    <Toolbar.Button
      className={cn(
        props.buttonClassName,
        isDisabled && "opacity-50 cursor-not-allowed hover:bg-transparent",
      )}
      data-provider-accent-color={props.entry.accentColor}
      onClick={() => !isDisabled && props.onSelectInstance(props.entry.instanceId)}
      onMouseEnter={() => props.setHoveredInstanceId(props.entry.instanceId)}
      onMouseLeave={() =>
        props.setHoveredInstanceId((current) =>
          current === props.entry.instanceId ? null : current,
        )
      }
      onFocus={() => props.setHoveredInstanceId(props.entry.instanceId)}
      onBlur={() =>
        props.setHoveredInstanceId((current) =>
          current === props.entry.instanceId ? null : current,
        )
      }
      disabled={isDisabled}
      focusableWhenDisabled={!isDisabled}
      aria-pressed={props.selected}
      type="button"
      aria-label={tooltip}
    >
      <ProviderInstanceIcon
        driverKind={props.entry.driverKind}
        displayName={props.entry.displayName}
        accentColor={props.entry.accentColor}
        acpRegistryAgentId={props.entry.acpRegistryAgentId}
        acpRegistryIconUrl={props.entry.acpRegistryIconUrl}
        showBadge={showInstanceBadge}
        badgeText={props.badgeText}
        className="size-6 z-30"
        iconClassName="size-5"
        indicatorBackground={
          props.hovered && !isDisabled
            ? "var(--muted)"
            : props.selected
              ? "var(--background)"
              : "color-mix(in oklab, var(--muted) 30%, transparent)"
        }
      />
    </Toolbar.Button>
  );

  const trigger = isDisabled ? (
    <span className={cn("relative block", !props.horizontal && "w-full")}>{button}</span>
  ) : (
    button
  );

  return (
    <div
      className={cn("relative", !props.horizontal && "w-full")}
      data-model-picker-provider={props.entry.instanceId}
    >
      <Tooltip>
        <TooltipTrigger render={trigger} />
        <TooltipPopup
          side={props.tooltipSide}
          sideOffset={PICKER_TOOLTIP_SIDE_OFFSET}
          align="center"
        >
          {tooltip}
        </TooltipPopup>
      </Tooltip>
    </div>
  );
});

// bottega: The sidebar and provider strip share the same selection and availability rules.
export const ModelPickerSidebar = memo(function ModelPickerSidebar(
  props: ModelPickerProviderProps & { orientation?: "vertical" | "horizontal" },
) {
  const m = useMessages();
  const horizontal = props.orientation === "horizontal";
  const tooltipSide = horizontal ? "top" : PICKER_TOOLTIP_SIDE;
  const handleSelect = (instanceId: ProviderInstanceId | "favorites") => {
    props.onSelectInstance(instanceId);
  };
  const showFavorites = props.showFavorites ?? true;
  const [hoveredInstanceId, setHoveredInstanceId] = useState<ProviderInstanceId | null>(null);
  const sidebarContentRef = useRef<HTMLDivElement>(null);
  const [selectedIndicatorTop, setSelectedIndicatorTop] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the selected provider item's DOM offset to position the selection indicator
  useLayoutEffect(() => {
    const content = sidebarContentRef.current;
    if (!content) {
      return;
    }
    const selectedItem = Array.from(
      content.querySelectorAll<HTMLElement>("[data-model-picker-provider]"),
    ).find((item) => item.dataset.modelPickerProvider === props.selectedInstanceId);
    // bottega: A row marks the selected provider with its button's fill instead.
    if (!selectedItem || horizontal) {
      setSelectedIndicatorTop(null);
      return;
    }
    setSelectedIndicatorTop(selectedItem.offsetTop + selectedItem.offsetHeight / 2 - 10);
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- adding, removing or reordering providers moves the selected item, so the indicator re-measures
    props.instanceEntries,
    props.selectedInstanceId,
    showFavorites,
    horizontal,
  ]);

  // bottega: In a row, Left and Right move between providers, so Up and Down return to search.
  const backToSearchKeys = horizontal ? ["ArrowUp", "ArrowDown"] : ["ArrowRight"];
  const providerButtonClassName = cn(
    "relative isolate flex cursor-pointer aspect-square items-center justify-center rounded-md transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10 focus-visible:outline-none",
    horizontal ? "size-8 aria-pressed:bg-foreground/10" : "w-full",
  );

  return (
    <Toolbar.Root
      className={cn(
        "shrink-0 overflow-hidden",
        // bottega: A 10px start inset puts each glyph, centered in its button, on the model
        // list's icon edge.
        horizontal ? "ps-2.5 pe-2 py-1" : "w-11 bg-muted/30",
      )}
      data-model-picker-sidebar="true"
      aria-label={m(msg("Providers"))}
      orientation={horizontal ? "horizontal" : "vertical"}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (backToSearchKeys.includes(event.key)) {
          event.preventDefault();
          props.onFocusSearch();
          return;
        }
      }}
    >
      <div
        className={cn(
          "overscroll-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          horizontal ? "overflow-x-auto" : "h-full overflow-y-auto",
        )}
      >
        <div
          ref={sidebarContentRef}
          className={cn(
            "relative flex gap-1",
            horizontal ? "w-max flex-row items-center" : "min-h-full flex-col p-1",
          )}
        >
          {selectedIndicatorTop !== null ? (
            <div
              data-model-picker-selected-indicator="true"
              className="pointer-events-none absolute right-1 z-10 h-5 w-0.75 rounded-full bg-primary transition-[top] duration-200 ease-out forced-colors:bg-[Highlight] motion-reduce:transition-none"
              style={{ top: selectedIndicatorTop }}
            />
          ) : null}
          {showFavorites ? (
            <>
              <div
                className={cn("relative", !horizontal && "w-full")}
                data-model-picker-provider="favorites"
              >
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Toolbar.Button
                        className={providerButtonClassName}
                        onClick={() => handleSelect("favorites")}
                        type="button"
                        aria-label={m(msg("Favorites"))}
                        aria-pressed={props.selectedInstanceId === "favorites"}
                      >
                        <StarIcon className="size-5 fill-current shrink-0" aria-hidden />
                      </Toolbar.Button>
                    }
                  />
                  <TooltipPopup
                    side={tooltipSide}
                    sideOffset={PICKER_TOOLTIP_SIDE_OFFSET}
                    align="center"
                  >
                    <T>Favorites</T>
                  </TooltipPopup>
                </Tooltip>
              </div>
              {/* bottega: A row needs no rule between Favorites and the providers. */}
              {horizontal ? null : <div className="border-b border-border/70" aria-hidden="true" />}
            </>
          ) : null}

          {props.instanceEntries.map((entry) => (
            <ModelPickerSidebarItem
              key={entry.instanceId}
              entry={entry}
              instanceEntries={props.instanceEntries}
              badgeText={props.badgeTextByInstanceId.get(entry.instanceId)}
              selected={props.selectedInstanceId === entry.instanceId}
              hovered={hoveredInstanceId === entry.instanceId}
              disabledInstanceIds={props.disabledInstanceIds}
              selectableUnavailableInstanceIds={props.selectableUnavailableInstanceIds}
              getDisabledInstanceTooltip={props.getDisabledInstanceTooltip}
              messageResolver={m}
              onSelectInstance={props.onSelectInstance}
              setHoveredInstanceId={setHoveredInstanceId}
              horizontal={horizontal}
              buttonClassName={providerButtonClassName}
              tooltipSide={tooltipSide}
            />
          ))}
        </div>
      </div>
    </Toolbar.Root>
  );
});
