/**
 * [INPUT]: Scoped sidebar settings, client sidebarRowLayout, settings search targets, SidebarRowStylePicker, SidebarRowLanesEditor, and SidebarPreviewStage.
 * [OUTPUT]: SidebarAppearanceSection — unified Customize sidebar card with tab-free Level 1 settings (thread organization, footer usage display, project grouping/order, uniform height, row presets), Level 2 custom lanes drill-in, and live preview.
 * [POS]: Top section of AppearanceSettingsPanel; consolidates sidebar organization, footer usage display, and thread row customization in one guided card.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import type { SidebarProjectGroupingMode, SidebarUsageStyle } from "@t3tools/contracts/settings";
import { DEFAULT_UNIFIED_SETTINGS, SidebarProjectSortOrder } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ChartNoAxesColumnIcon,
  FolderIcon,
  InboxIcon,
  RotateCcwIcon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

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
import { localSidebarRowLayoutSetAt } from "~/hooks/useDefaultTheme";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { SidebarPreviewStage } from "./SidebarPreviewStage";
import { SidebarRowLanesEditor } from "./SidebarRowLanesEditor";
import { SidebarRowStylePicker } from "./SidebarRowStylePicker";
import {
  applySidebarRowPreset,
  DEFAULT_SIDEBAR_ROW_PRESET_ID,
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
  "sidebar-usage-style",
  "project-grouping",
  "project-order",
  "sidebar-row-layout",
]);

function saveRowLayout(layout: SidebarRowLayout) {
  updateClientSettings({
    sidebarRowLayout: storedSidebarRowLayout(layout),
    sidebarRowLayoutSetAt: localSidebarRowLayoutSetAt(),
  });
}

function MiniUsageRingIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 shrink-0 -rotate-90">
      <circle
        cx="8"
        cy="8"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        opacity="0.28"
      />
      <circle
        cx="8"
        cy="8"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeDasharray="34.56"
        strokeDashoffset="10"
      />
    </svg>
  );
}

function SidebarSegmentedControl<Value extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: {
  readonly ariaLabel: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{
    readonly value: Value;
    readonly label: string;
    readonly icon: ReactNode;
  }>;
  readonly onChange: (value: Value) => void;
}) {
  return (
    <RadioGroupPrimitive
      value={value}
      onValueChange={(nextValue) => {
        const match = options.find((option) => option.value === nextValue);
        if (match) onChange(match.value);
      }}
      aria-label={ariaLabel}
      className="inline-flex w-full flex-row items-center gap-0.5 rounded-lg border border-border/60 bg-muted/60 p-0.5 @min-[24rem]/sidebar-row:w-auto"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <RadioPrimitive.Root
            key={option.value}
            value={option.value}
            nativeButton
            render={<button type="button" />}
            className={cn(
              "inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-[background-color,color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @min-[24rem]/sidebar-row:flex-initial",
              active
                ? "bg-background text-foreground shadow-2xs ring-1 ring-border/70"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            <span>{option.label}</span>
          </RadioPrimitive.Root>
        );
      })}
    </RadioGroupPrimitive>
  );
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
            ariaLabel={gt`Reset sidebar thread rows to default`}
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

export function SidebarAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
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

  const isFolders = settings.boringSidebarEnabled;
  const uniformHeight = isUniformCardHeight(rowLayout);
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
    saveRowLayout(applySidebarRowPreset(rowLayout, DEFAULT_SIDEBAR_ROW_PRESET_ID));
  };

  const organizationOptions = [
    {
      value: "inbox" as const,
      label: gt({ context: "sidebar thread organization mode" })`Inbox`,
      icon: <InboxIcon className="size-3.5 shrink-0" aria-hidden />,
    },
    {
      value: "folders" as const,
      label: gt({ context: "sidebar thread organization mode" })`Projects`,
      icon: <FolderIcon className="size-3.5 shrink-0" aria-hidden />,
    },
  ];

  const usageStyleOptions: ReadonlyArray<{
    readonly value: SidebarUsageStyle;
    readonly label: string;
    readonly icon: ReactNode;
  }> = [
    {
      value: "button",
      label: gt({ context: "sidebar footer usage display mode" })`Button`,
      icon: <ChartNoAxesColumnIcon className="size-3.5 shrink-0" aria-hidden />,
    },
    {
      value: "rings",
      label: gt({ context: "sidebar footer usage display mode" })`Rings`,
      icon: <MiniUsageRingIcon />,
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
        <h2 className="text-base font-semibold text-foreground">{gt`Customize sidebar`}</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {gt`Choose how your sidebar organizes threads, customize thread rows, and pick how usage appears at the bottom.`}
        </p>
      </div>

      {/* Unified split card: Level 1 flat settings drill into Level 2 lanes alongside one live preview. */}
      <div
        data-testid="sidebar-appearance-card"
        className="grid overflow-hidden rounded-xl border border-border/60 bg-background outline-none @min-[48rem]/sidebar-card:grid-cols-[minmax(27rem,1fr)_minmax(19.5rem,21.5rem)]"
      >
        <div className="flex min-w-0 flex-col bg-background">
          {/* 2-Level Horizontal Drill Track: Level 1 Settings <-> Level 2 Custom Lanes */}
          <div className="overflow-hidden bg-background">
            <div
              className={cn(
                "flex w-[200%] motion-safe:transition-transform motion-safe:duration-350 motion-safe:ease-(--ease-drawer)",
                isCustomizing ? "-translate-x-1/2" : "translate-x-0",
              )}
            >
              {/* Level 1: Tab-free sidebar settings + row presets */}
              <div
                aria-hidden={isCustomizing}
                inert={isCustomizing ? true : undefined}
                className={cn("w-1/2 shrink-0", isCustomizing && "max-h-96 overflow-hidden")}
              >
                <div className="divide-y divide-border/50">
                  <SidebarSettingRow
                    id="boring-sidebar"
                    stackOnNarrow
                    title={gt`Thread organization`}
                    description={gt`Lead with attention in Inbox, or group threads by project folder.`}
                    resetAction={
                      settings.boringSidebarEnabled !==
                      DEFAULT_UNIFIED_SETTINGS.boringSidebarEnabled ? (
                        <SettingResetButton
                          ariaLabel={gt`Reset thread organization to default`}
                          onClick={() =>
                            updateSettings({
                              boringSidebarEnabled: DEFAULT_UNIFIED_SETTINGS.boringSidebarEnabled,
                            })
                          }
                        />
                      ) : null
                    }
                    control={
                      <SidebarSegmentedControl
                        ariaLabel={gt`Thread organization`}
                        value={isFolders ? "folders" : "inbox"}
                        options={organizationOptions}
                        onChange={(next) =>
                          updateSettings({ boringSidebarEnabled: next === "folders" })
                        }
                      />
                    }
                  />

                  {isFolders ? (
                    <SidebarSettingRow
                      {...setting("boring-sidebar-multiline")}
                      description={gt`Show folder threads on two lines: the title, then your customized row items.`}
                      resetAction={
                        settings.boringSidebarMultilineRows !==
                        DEFAULT_UNIFIED_SETTINGS.boringSidebarMultilineRows ? (
                          <SettingResetButton
                            ariaLabel={gt`Reset two-line folder rows to default`}
                            onClick={() =>
                              updateSettings({
                                boringSidebarMultilineRows:
                                  DEFAULT_UNIFIED_SETTINGS.boringSidebarMultilineRows,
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
                          aria-label={gt`Two-line folder rows`}
                        />
                      }
                    />
                  ) : (
                    <SidebarSettingRow
                      {...setting("working-shelf")}
                      description={
                        <T>
                          Fold working and monitoring threads into a Working section. They return to
                          the top of the inbox when they need you.
                        </T>
                      }
                      resetAction={
                        settings.sidebarWorkingShelfEnabled !==
                        DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled ? (
                          <SettingResetButton
                            ariaLabel={gt`Reset working section to default`}
                            onClick={() =>
                              updateSettings({
                                sidebarWorkingShelfEnabled:
                                  DEFAULT_UNIFIED_SETTINGS.sidebarWorkingShelfEnabled,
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
                          aria-label={gt`Working section`}
                        />
                      }
                    />
                  )}

                  <SidebarSettingRow
                    {...setting("sidebar-usage-style")}
                    stackOnNarrow
                    description={gt`Show a single usage button or circular quota rings for each connected agent.`}
                    resetAction={
                      settings.sidebarUsageStyle !== DEFAULT_UNIFIED_SETTINGS.sidebarUsageStyle ? (
                        <SettingResetButton
                          ariaLabel={gt`Reset footer usage display to default`}
                          onClick={() =>
                            updateSettings({
                              sidebarUsageStyle: DEFAULT_UNIFIED_SETTINGS.sidebarUsageStyle,
                            })
                          }
                        />
                      ) : null
                    }
                    control={
                      <SidebarSegmentedControl
                        ariaLabel={gt`Footer usage display`}
                        value={settings.sidebarUsageStyle}
                        options={usageStyleOptions}
                        onChange={(next) => updateSettings({ sidebarUsageStyle: next })}
                      />
                    }
                  />

                  <SidebarSettingRow
                    {...setting("project-grouping")}
                    description={<T>Combine matching repositories across environments.</T>}
                    resetAction={
                      settings.sidebarProjectGroupingMode !==
                      DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode ? (
                        <SettingResetButton
                          ariaLabel={gt`Reset project grouping to default`}
                          onClick={() =>
                            updateSettings({
                              sidebarProjectGroupingMode:
                                DEFAULT_UNIFIED_SETTINGS.sidebarProjectGroupingMode,
                            })
                          }
                        />
                      ) : null
                    }
                    control={
                      <Switch
                        checked={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
                        onCheckedChange={(checked) => handleToggleProjectGrouping(Boolean(checked))}
                        aria-label={gt`Project grouping`}
                      />
                    }
                  />

                  <SidebarSettingRow
                    {...setting("project-order")}
                    stackOnNarrow
                    description={
                      <T>Order of projects in the sidebar project picker and command palette.</T>
                    }
                    resetAction={
                      settings.sidebarProjectSortOrder !==
                      DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder ? (
                        <SettingResetButton
                          ariaLabel={gt`Reset project order to default`}
                          onClick={() =>
                            updateSettings({
                              sidebarProjectSortOrder:
                                DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder,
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
                          className="w-full @min-[24rem]/sidebar-row:w-auto @min-[24rem]/sidebar-row:min-w-44!"
                          aria-label={gt`Project order`}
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
                    title={gt`Uniform card height`}
                    description={gt`Keep empty lines on sparse threads so every row aligns cleanly.`}
                    resetAction={
                      uniformHeight ? (
                        <SettingResetButton
                          ariaLabel={gt`Reset uniform card height to default`}
                          onClick={() => saveRowLayout(setUniformCardHeight(rowLayout, false))}
                        />
                      ) : null
                    }
                    control={
                      <Switch
                        checked={uniformHeight}
                        onCheckedChange={(checked) =>
                          saveRowLayout(setUniformCardHeight(rowLayout, Boolean(checked)))
                        }
                        aria-label={gt`Uniform card height`}
                      />
                    }
                  />

                  <SidebarRowPickerSettingRow
                    {...setting("sidebar-row-layout")}
                    rowLayout={rowLayout}
                    onSelectPreset={(presetId) =>
                      saveRowLayout(applySidebarRowPreset(rowLayout, presetId))
                    }
                    onOpenCustom={() => setIsCustomizing(true)}
                    onResetLines={handleResetRowLines}
                  />
                </div>
              </div>

              {/* Level 2: Custom layout header + 4-Lane Drag-and-Drop Builder */}
              <div
                aria-hidden={!isCustomizing}
                inert={!isCustomizing ? true : undefined}
                className={cn("w-1/2 shrink-0", !isCustomizing && "max-h-96 overflow-hidden")}
              >
                <div className="flex h-12.5 shrink-0 items-center gap-2.5 border-b border-border/60 bg-background px-3.5">
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={gt({ context: "return from custom sidebar row layout" })`Back`}
                    onClick={handleStepBack}
                  >
                    <ArrowLeftIcon aria-hidden />
                  </Button>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                    {gt`Custom layout`}
                  </span>
                  {rowLinesCustomized ? (
                    <Button size="xs" variant="ghost-muted" onClick={handleResetRowLines}>
                      <RotateCcwIcon aria-hidden />
                      <span>{gt`Reset`}</span>
                    </Button>
                  ) : null}
                </div>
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
          sidebarUsageStyle={settings.sidebarUsageStyle}
          rowLayout={rowLayout}
          zoomed={isCustomizing}
        />
      </div>
    </section>
  );
}
