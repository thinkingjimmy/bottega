/**
 * [INPUT]: Scoped sidebar settings, client sidebarRowLayout, settings search targets, playSettleConfetti, SidebarRowStylePicker, SidebarRowLanesEditor, and SidebarPreviewStage.
 * [OUTPUT]: SidebarAppearanceSection — unified Appearance hero card combining layout tabs, Level 1 H2 height switch + V1 row presets, Level 2 B1 custom lanes drill-in, and Z1 whole-sidebar zoom preview.
 * [POS]: Top section of AppearanceSettingsPanel; consolidates sidebar layout, sidebar preferences, and thread row customization in one guided card.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarProjectGroupingMode } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS, SidebarProjectSortOrder } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, FolderIcon, InboxIcon, PartyPopperIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { playSettleConfetti } from "~/bottega/sidebar/confetti/settleConfetti";
import type { SidebarPointerSensor } from "~/components/Sidebar.pointer";
import {
  resolveSidebarRowLayout,
  storedSidebarRowLayout,
  type SidebarRowLayout,
} from "~/components/sidebar/sidebarRowLayout";
import {
  isProjectGroupingEnabled,
  projectGroupingModeFromToggle,
  readLastEnabledProjectGroupingMode,
  rememberEnabledProjectGroupingMode,
} from "~/components/settings/SettingsPanels.logic";
import {
  SettingResetButton,
  useSettingsSearchTarget,
  useSettingsSearchTargetId,
} from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { SidebarPreviewStage } from "./SidebarPreviewStage";
import { SidebarRowLanesEditor } from "./SidebarRowLanesEditor";
import { SidebarRowStylePicker } from "./SidebarRowStylePicker";
import {
  applySidebarRowPreset,
  detectSidebarRowPreset,
  hasCustomRowLines,
  isUniformCardHeight,
  setUniformCardHeight,
  type SidebarRowPresetId,
} from "./sidebarRowPresets";

const SIDEBAR_PROJECT_SORT_ORDER_LABELS: Record<SidebarProjectSortOrder, string> = {
  updated_at: msg("Last user message"),
  created_at: msg("Created at"),
  manual: msg("Manual"),
};
const isSidebarProjectSortOrder = Schema.is(SidebarProjectSortOrder);

const LEVEL_1_SEARCH_TARGET_IDS: ReadonlySet<string> = new Set([
  "sidebar",
  "boring-sidebar",
  "boring-sidebar-multiline",
  "working-shelf",
  "project-grouping",
  "project-order",
  "settle-confetti",
  "sidebar-row-layout",
]);

function saveRowLayout(layout: SidebarRowLayout) {
  updateClientSettings({ sidebarRowLayout: storedSidebarRowLayout(layout) });
}

function SidebarSettingRow({
  id,
  title,
  description,
  resetAction,
  control,
  stackOnNarrow = false,
}: {
  readonly id?: string;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly resetAction?: ReactNode;
  readonly control: ReactNode;
  readonly stackOnNarrow?: boolean;
}) {
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(id);
  return (
    <div
      id={id}
      ref={targetRef}
      tabIndex={id ? -1 : undefined}
      data-slot="settings-row"
      className="@container/sidebar-row px-4 py-3 outline-none"
    >
      <div
        className={cn(
          stackOnNarrow
            ? "flex flex-col gap-2.5 @min-[24rem]/sidebar-row:grid @min-[24rem]/sidebar-row:grid-cols-[minmax(0,1fr)_auto] @min-[24rem]/sidebar-row:items-center @min-[24rem]/sidebar-row:gap-4"
            : "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4",
        )}
      >
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-foreground">{title}</h3>
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        <div
          className={cn(
            "flex shrink-0 items-center gap-2",
            stackOnNarrow
              ? "w-full @min-[24rem]/sidebar-row:w-auto @min-[24rem]/sidebar-row:justify-end"
              : "justify-end",
          )}
        >
          {resetAction}
          {control}
        </div>
      </div>
    </div>
  );
}

function SidebarRowPickerSettingRow({
  id,
  title,
  rowLayout,
  onSelectPreset,
  onOpenCustom,
  onResetLines,
}: {
  readonly id?: string;
  readonly title: ReactNode;
  readonly rowLayout: SidebarRowLayout;
  readonly onSelectPreset: (presetId: SidebarRowPresetId) => void;
  readonly onOpenCustom: () => void;
  readonly onResetLines: () => void;
}) {
  const gt = useGT();
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(id);
  const activeChoice = detectSidebarRowPreset(rowLayout);
  const customized = hasCustomRowLines(rowLayout);

  return (
    <div
      id={id}
      ref={targetRef}
      tabIndex={id ? -1 : undefined}
      data-slot="settings-row"
      className="@container/sidebar-row px-4 py-3 outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <h3 className="text-sm font-medium text-foreground">{title}</h3>
          {customized ? (
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
          ) : null}
        </div>
        {customized ? (
          <SettingResetButton
            ariaLabel={gt("Reset sidebar thread rows to default")}
            onClick={onResetLines}
          />
        ) : null}
      </div>
      <div className="mt-2.5">
        <SidebarRowStylePicker
          activeChoice={activeChoice}
          onSelectPreset={onSelectPreset}
          onOpenCustom={onOpenCustom}
        />
      </div>
    </div>
  );
}

function SidebarDetailRows({
  mode,
  active,
  rowLayout,
  onTryConfetti,
  onToggleProjectGrouping,
  onSelectPreset,
  onToggleUniformHeight,
  onResetUniformHeight,
  onResetRowLines,
  onOpenCustom,
}: {
  readonly mode: "inbox" | "folders";
  readonly active: boolean;
  readonly rowLayout: SidebarRowLayout;
  readonly onTryConfetti: () => void;
  readonly onToggleProjectGrouping: (checked: boolean) => void;
  readonly onSelectPreset: (presetId: SidebarRowPresetId) => void;
  readonly onToggleUniformHeight: (checked: boolean) => void;
  readonly onResetUniformHeight: () => void;
  readonly onResetRowLines: () => void;
  readonly onOpenCustom: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const isFolders = mode === "folders";
  const uniformHeight = isUniformCardHeight(rowLayout);

  // Keep unique search target IDs only on the visible slide so DOM IDs never duplicate.
  const rowTarget = (id: Parameters<typeof setting>[0]) => {
    const props = setting(id);
    return active ? props : { title: props.title };
  };

  return (
    <div className="divide-y divide-border/50">
      {isFolders ? (
        <SidebarSettingRow
          {...rowTarget("boring-sidebar-multiline")}
          description={gt(
            "Show folder threads on two lines: the title, then your customized row items.",
          )}
          resetAction={
            settings.boringSidebarMultilineRows !==
            DEFAULT_UNIFIED_SETTINGS.boringSidebarMultilineRows ? (
              <SettingResetButton
                ariaLabel={gt("Reset two-line folder rows to default")}
                onClick={() =>
                  updateSettings({
                    boringSidebarMultilineRows: DEFAULT_UNIFIED_SETTINGS.boringSidebarMultilineRows,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.boringSidebarMultilineRows}
              onCheckedChange={(checked) =>
                updateSettings({ boringSidebarMultilineRows: Boolean(checked) })
              }
              aria-label={gt("Two-line folder rows")}
            />
          }
        />
      ) : (
        <SidebarSettingRow
          {...rowTarget("working-shelf")}
          description={
            <T>
              Fold working and monitoring threads into a Working section. They return to the top of
              the inbox when they need you.
            </T>
          }
          resetAction={
            settings.sidebarWorkingShelfEnabled !==
            DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled ? (
              <SettingResetButton
                ariaLabel={gt("Reset working section to default")}
                onClick={() =>
                  updateSettings({
                    sidebarWorkingShelfEnabled: DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.sidebarWorkingShelfEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarWorkingShelfEnabled: Boolean(checked) })
              }
              aria-label={gt("Working section")}
            />
          }
        />
      )}

      <SidebarSettingRow
        {...rowTarget("project-grouping")}
        description={<T>Combine matching repositories across environments.</T>}
        resetAction={
          settings.sidebarProjectGroupingMode !==
          DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode ? (
            <SettingResetButton
              ariaLabel={gt("Reset project grouping to default")}
              onClick={() =>
                updateSettings({
                  sidebarProjectGroupingMode: DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
            onCheckedChange={(checked) => onToggleProjectGrouping(Boolean(checked))}
            aria-label={gt("Project grouping")}
          />
        }
      />

      <SidebarSettingRow
        {...rowTarget("project-order")}
        stackOnNarrow
        description={<T>Order of projects in the sidebar project picker and command palette.</T>}
        resetAction={
          settings.sidebarProjectSortOrder !== DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder ? (
            <SettingResetButton
              ariaLabel={gt("Reset project order to default")}
              onClick={() =>
                updateSettings({
                  sidebarProjectSortOrder: DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder,
                })
              }
            />
          ) : null
        }
        control={
          <Select
            value={settings.sidebarProjectSortOrder}
            onValueChange={(value) => {
              if (isSidebarProjectSortOrder(value)) {
                updateSettings({ sidebarProjectSortOrder: value });
              }
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-full @min-[24rem]/sidebar-row:w-44"
              aria-label={gt("Project order")}
            >
              <SelectValue>
                {m(SIDEBAR_PROJECT_SORT_ORDER_LABELS[settings.sidebarProjectSortOrder])}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {SidebarProjectSortOrder.literals.map((sortOrder) => (
                <SelectItem hideIndicator key={sortOrder} value={sortOrder}>
                  {m(SIDEBAR_PROJECT_SORT_ORDER_LABELS[sortOrder])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />

      <SidebarSettingRow
        {...rowTarget("settle-confetti")}
        description={<T>Show confetti when you settle a thread with the sidebar button.</T>}
        resetAction={
          settings.sidebarSettleConfettiEnabled !==
          DEFAULT_UNIFIED_SETTINGS.sidebarSettleConfettiEnabled ? (
            <SettingResetButton
              ariaLabel={gt("Reset settle confetti to default")}
              onClick={() =>
                updateSettings({
                  sidebarSettleConfettiEnabled:
                    DEFAULT_UNIFIED_SETTINGS.sidebarSettleConfettiEnabled,
                })
              }
            />
          ) : null
        }
        control={
          <div className="flex items-center gap-2">
            {settings.sidebarSettleConfettiEnabled ? (
              <Button size="xs" variant="outline" onClick={onTryConfetti}>
                <PartyPopperIcon className="size-3" />
                <span>{gt("Try it")}</span>
              </Button>
            ) : null}
            <Switch
              checked={settings.sidebarSettleConfettiEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ sidebarSettleConfettiEnabled: Boolean(checked) })
              }
              aria-label={gt("Confetti on settle")}
            />
          </div>
        }
      />

      <SidebarSettingRow
        title={gt("Uniform card height")}
        description={gt("Keep empty lines on sparse threads so every row aligns cleanly.")}
        resetAction={
          uniformHeight ? (
            <SettingResetButton
              ariaLabel={gt("Reset uniform card height to default")}
              onClick={onResetUniformHeight}
            />
          ) : null
        }
        control={
          <Switch
            checked={uniformHeight}
            onCheckedChange={(checked) => onToggleUniformHeight(Boolean(checked))}
            aria-label={gt("Uniform card height")}
          />
        }
      />

      <SidebarRowPickerSettingRow
        {...rowTarget("sidebar-row-layout")}
        rowLayout={rowLayout}
        onSelectPreset={onSelectPreset}
        onOpenCustom={onOpenCustom}
        onResetLines={onResetRowLines}
      />
    </div>
  );
}

export function SidebarAppearanceSection() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const storedRowLayout = useClientSettings((client) => client.sidebarRowLayout);
  const rowLayout = resolveSidebarRowLayout(storedRowLayout);

  const [isCustomizing, setIsCustomizing] = useState(false);
  const searchTargetId = useSettingsSearchTargetId();
  const [lastSearchTargetId, setLastSearchTargetId] = useState<string | null>(searchTargetId);
  if (searchTargetId !== lastSearchTargetId) {
    setLastSearchTargetId(searchTargetId);
    if (searchTargetId !== null && LEVEL_1_SEARCH_TARGET_IDS.has(searchTargetId) && isCustomizing) {
      setIsCustomizing(false);
    }
  }

  const lastEnabledProjectGroupingMode = useRef<SidebarProjectGroupingMode>(
    readLastEnabledProjectGroupingMode(),
  );
  const sensorRef = useRef<SidebarPointerSensor | null>(null);
  const sectionTargetRef = useSettingsSearchTarget<HTMLElement>("sidebar");
  const layoutTargetRef = useSettingsSearchTarget<HTMLDivElement>("boring-sidebar");

  const isFolders = settings.boringSidebarEnabled;
  const rowLinesCustomized = hasCustomRowLines(rowLayout);

  const handleToggleProjectGrouping = (checked: boolean) => {
    if (!checked && settings.sidebarProjectGroupingMode !== "separate") {
      lastEnabledProjectGroupingMode.current = settings.sidebarProjectGroupingMode;
      rememberEnabledProjectGroupingMode(settings.sidebarProjectGroupingMode);
    }
    updateSettings({
      sidebarProjectGroupingMode: projectGroupingModeFromToggle(
        checked,
        lastEnabledProjectGroupingMode.current,
      ),
    });
  };

  const handleStepBack = () => {
    sensorRef.current?.cancel();
    setIsCustomizing(false);
  };

  const handleResetRowLines = () => {
    saveRowLayout(applySidebarRowPreset(rowLayout, "default"));
  };

  const modeOptions = [
    {
      id: "inbox" as const,
      enabled: false,
      icon: InboxIcon,
      title: gt("Inbox first"),
      badge: gt("Default"),
    },
    {
      id: "folders" as const,
      enabled: true,
      icon: FolderIcon,
      title: gt("Project folders"),
      badge: null,
    },
  ];

  return (
    <section
      id="sidebar"
      ref={sectionTargetRef}
      tabIndex={-1}
      className="@container/sidebar-card space-y-3 outline-none"
    >
      <div data-settings-scroll-target className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">
          {gt("Choose how your sidebar organizes work")}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {gt(
            "Decide whether attention or project boundaries lead, and customize what each thread row shows.",
          )}
        </p>
      </div>

      {/* Unified split card: Level 1 mode tabs & controls drill into Level 2 lanes alongside one live preview. */}
      <div
        id="boring-sidebar"
        ref={layoutTargetRef}
        tabIndex={-1}
        data-testid="sidebar-appearance-card"
        className="grid overflow-hidden rounded-xl border border-border/60 bg-background outline-none @min-[48rem]/sidebar-card:grid-cols-[minmax(27rem,1fr)_minmax(19.5rem,21.5rem)]"
      >
        <div className="flex min-w-0 flex-col bg-background">
          {/* B1 Header Takeover: morphs smoothly between Level 1 mode tabs and Level 2 [←] Custom layout bar. */}
          <div className="relative h-12.5 shrink-0 overflow-hidden border-b border-border/60 bg-muted/35">
            <div
              aria-hidden={isCustomizing}
              inert={isCustomizing ? true : undefined}
              className={cn(
                "absolute inset-0 motion-safe:transition-[opacity,transform] motion-safe:duration-220 motion-safe:ease-(--ease-drawer)",
                isCustomizing
                  ? "pointer-events-none -translate-y-1.5 opacity-0"
                  : "translate-y-0 opacity-100",
              )}
            >
              <div
                role="radiogroup"
                aria-label={gt("Sidebar layout")}
                className="grid h-full grid-cols-2"
              >
                {modeOptions.map((option, index) => {
                  const Icon = option.icon;
                  const active = isFolders === option.enabled;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateSettings({ boringSidebarEnabled: option.enabled })}
                      className={cn(
                        "relative flex min-w-0 cursor-pointer flex-row flex-nowrap items-center gap-2.5 px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        index > 0 && "border-l border-border/60",
                        active ? "bg-background" : "hover:bg-accent/40",
                      )}
                    >
                      {active ? (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0 -bottom-px z-10 h-0.5 bg-background"
                        />
                      ) : null}
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-6.5 shrink-0 items-center justify-center rounded-md border transition-colors",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border/70 bg-background text-muted-foreground",
                        )}
                      >
                        <Icon className="size-3.5" />
                      </span>
                      <span
                        className={cn(
                          "min-w-0 truncate text-sm leading-none font-medium transition-colors",
                          active ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {option.title}
                      </span>
                      {option.badge ? (
                        <span className="shrink-0 rounded-full border border-border/60 bg-muted px-1.5 py-0.5 text-3xs leading-none font-medium text-muted-foreground">
                          {option.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              aria-hidden={!isCustomizing}
              inert={!isCustomizing ? true : undefined}
              className={cn(
                "absolute inset-0 flex items-center gap-2.5 bg-background px-3.5 motion-safe:transition-[opacity,transform] motion-safe:duration-220 motion-safe:ease-(--ease-drawer)",
                isCustomizing
                  ? "translate-y-0 opacity-100"
                  : "pointer-events-none translate-y-1.5 opacity-0",
              )}
            >
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={gt("Back", { $context: "return from custom sidebar row layout" })}
                onClick={handleStepBack}
              >
                <ArrowLeftIcon aria-hidden />
              </Button>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                {gt("Custom layout")}
              </span>
              {rowLinesCustomized ? (
                <Button size="xs" variant="ghost-muted" onClick={handleResetRowLines}>
                  <RotateCcwIcon aria-hidden />
                  <span>{gt("Reset")}</span>
                </Button>
              ) : null}
            </div>
          </div>

          {/* 2-Level Horizontal Drill Track: Level 1 Overview <-> Level 2 Custom Lanes */}
          <div className="overflow-hidden bg-background">
            <div
              className={cn(
                "flex w-[200%] motion-safe:transition-transform motion-safe:duration-350 motion-safe:ease-(--ease-drawer)",
                isCustomizing ? "-translate-x-1/2" : "translate-x-0",
              )}
            >
              {/* Level 1: Mode-specific controls + H2 Uniform card height + V1 Sidebar thread rows */}
              <div
                aria-hidden={isCustomizing}
                inert={isCustomizing ? true : undefined}
                className={cn("w-1/2 shrink-0", isCustomizing && "max-h-96 overflow-hidden")}
              >
                <div className="overflow-hidden bg-background">
                  <div
                    className={cn(
                      "flex w-[200%] motion-safe:transition-transform motion-safe:duration-350 motion-safe:ease-(--ease-drawer)",
                      isFolders ? "-translate-x-1/2" : "translate-x-0",
                    )}
                  >
                    <div
                      aria-hidden={isFolders}
                      inert={isFolders ? true : undefined}
                      className="w-1/2 shrink-0"
                    >
                      <SidebarDetailRows
                        mode="inbox"
                        active={!isFolders && !isCustomizing}
                        rowLayout={rowLayout}
                        onTryConfetti={() => void playSettleConfetti()}
                        onToggleProjectGrouping={handleToggleProjectGrouping}
                        onSelectPreset={(presetId) =>
                          saveRowLayout(applySidebarRowPreset(rowLayout, presetId))
                        }
                        onToggleUniformHeight={(checked) =>
                          saveRowLayout(setUniformCardHeight(rowLayout, checked))
                        }
                        onResetUniformHeight={() =>
                          saveRowLayout(setUniformCardHeight(rowLayout, false))
                        }
                        onResetRowLines={handleResetRowLines}
                        onOpenCustom={() => setIsCustomizing(true)}
                      />
                    </div>
                    <div
                      aria-hidden={!isFolders}
                      inert={!isFolders ? true : undefined}
                      className="w-1/2 shrink-0"
                    >
                      <SidebarDetailRows
                        mode="folders"
                        active={isFolders && !isCustomizing}
                        rowLayout={rowLayout}
                        onTryConfetti={() => void playSettleConfetti()}
                        onToggleProjectGrouping={handleToggleProjectGrouping}
                        onSelectPreset={(presetId) =>
                          saveRowLayout(applySidebarRowPreset(rowLayout, presetId))
                        }
                        onToggleUniformHeight={(checked) =>
                          saveRowLayout(setUniformCardHeight(rowLayout, checked))
                        }
                        onResetUniformHeight={() =>
                          saveRowLayout(setUniformCardHeight(rowLayout, false))
                        }
                        onResetRowLines={handleResetRowLines}
                        onOpenCustom={() => setIsCustomizing(true)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Level 2: 4-Lane Drag-and-Drop Builder */}
              <div
                aria-hidden={!isCustomizing}
                inert={!isCustomizing ? true : undefined}
                className={cn("w-1/2 shrink-0", !isCustomizing && "max-h-96 overflow-hidden")}
              >
                <SidebarRowLanesEditor
                  layout={rowLayout}
                  onChangeLayout={saveRowLayout}
                  sensorRef={sensorRef}
                  boringSidebarEnabled={settings.boringSidebarEnabled}
                  boringSidebarMultilineRows={settings.boringSidebarMultilineRows}
                  onEnableMultilineRows={() => updateSettings({ boringSidebarMultilineRows: true })}
                />
              </div>
            </div>
          </div>
        </div>

        <SidebarPreviewStage
          boringSidebarEnabled={settings.boringSidebarEnabled}
          boringSidebarMultilineRows={settings.boringSidebarMultilineRows}
          workingShelfEnabled={settings.sidebarWorkingShelfEnabled}
          projectGroupingEnabled={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
          projectSortOrder={settings.sidebarProjectSortOrder}
          rowLayout={rowLayout}
          zoomed={isCustomizing}
        />
      </div>
    </section>
  );
}
