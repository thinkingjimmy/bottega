import { Toolbar } from "@base-ui/react/toolbar";
import { type ProviderInstanceId } from "@t3tools/contracts";
import { memo, type Dispatch, type SetStateAction, useLayoutEffect, useRef, useState } from "react";
import { msg, T, useMessages } from "gt-react";
import { StarIcon } from "lucide-react";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { cn } from "~/lib/utils";
import type { MessageResolver } from "../../i18n/messages";
import {
  isProviderInstancePickerReady,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";

function describeUnavailableInstance(
  entry: ProviderInstanceEntry,
  resolve: MessageResolver,
): string {
  const label = entry.displayName;
  // An unavailable instance (a driver this build lacks or the policy leaves out) says why instead.
  if ((!entry.enabled && entry.isAvailable) || entry.status === "disabled") {
    return resolve(msg`${{ label }}: Disabled in settings.`);
  }
  if (entry.status === "ready" && entry.isAvailable) {
    return label;
  }
  const message = entry.snapshot.message?.trim();
  if (message) {
    return resolve(
      entry.status === "error"
        ? msg`${{ label }}: Unavailable. ${{ message }}`
        : entry.status === "warning"
          ? msg`${{ label }}: Limited. ${{ message }}`
          : msg`${{ label }}: Not ready. ${{ message }}`,
    );
  }
  return resolve(
    entry.status === "error"
      ? msg`${{ label }}: Unavailable.`
      : entry.status === "warning"
        ? msg`${{ label }}: Limited.`
        : msg`${{ label }}: Not ready.`,
  );
}

// bottega: Share availability and tooltip text with the docked provider strip.
export function modelPickerProviderStatus(
  entry: ProviderInstanceEntry,
  props: {
    disabledInstanceIds?: ReadonlySet<ProviderInstanceId> | undefined;
    selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId> | undefined;
    getDisabledInstanceTooltip?: ((entry: ProviderInstanceEntry) => string) | undefined;
  },
  resolve: MessageResolver,
) {
  const isUnavailable = !isProviderInstancePickerReady(entry);
  const isContextDisabled = props.disabledInstanceIds?.has(entry.instanceId) ?? false;
  const unavailableSelectionIsReachable =
    props.selectableUnavailableInstanceIds?.has(entry.instanceId) ?? false;
  const isDisabled = (isUnavailable && !unavailableSelectionIsReachable) || isContextDisabled;
  const tooltip = isUnavailable
    ? describeUnavailableInstance(entry, resolve)
    : isContextDisabled
      ? (props.getDisabledInstanceTooltip?.(entry) ?? entry.displayName)
      : entry.displayName;

  return { isDisabled, tooltip };
}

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

export const ModelPickerSidebar = memo(function ModelPickerSidebar(props: {
  /** bottega: The composer's docked picker lays the providers out in a row under search. */
  orientation?: "vertical" | "horizontal";
  selectedInstanceId: ProviderInstanceId | "favorites";
  onSelectInstance: (instanceId: ProviderInstanceId | "favorites") => void;
  onFocusSearch: () => void;
  instanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  /** Resolved over the picker's full instance list, so the rail matches the rows and trigger. */
  badgeTextByInstanceId: ReadonlyMap<ProviderInstanceId, string>;
  showFavorites?: boolean;
  disabledInstanceIds?: ReadonlySet<ProviderInstanceId>;
  selectableUnavailableInstanceIds?: ReadonlySet<ProviderInstanceId>;
  getDisabledInstanceTooltip?: (entry: ProviderInstanceEntry) => string;
}) {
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
    // Adding, removing or reordering providers moves the selected item, so the indicator re-measures.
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
