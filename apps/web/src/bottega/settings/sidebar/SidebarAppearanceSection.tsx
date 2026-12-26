/**
 * [INPUT]: Scoped sidebar settings, client sidebarRowLayout, settings search targets, SidebarRowStylePicker, SidebarRowLanesEditor, and SidebarPreviewStage.
 * [OUTPUT]: Sidebar organization, templates, empty rows, grouping, order and usage display.
 * [POS]: Appearance settings, with an inline preview on desktop and a separate editor on phones.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import type { SidebarProjectGroupingMode, SidebarUsageStyle } from "@t3tools/contracts/settings";
import { DEFAULT_UNIFIED_SETTINGS, SidebarProjectSortOrder } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  ChartNoAxesColumnIcon,
  Undo2Icon,
  RotateCcwIcon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import type { SidebarPointerSensor } from "~/components/Sidebar.pointer";
import { type SidebarRowLayout } from "~/components/sidebar/sidebarRowLayout";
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
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { useMediaQuery } from "~/hooks/useMediaQuery";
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
  ORGANIZATIONS,
  TEMPLATE_LABELS,
  TEMPLATE_IDS,
  sidebarOrganization,
  readSidebarRows,
  saveSidebarRows,
  isUniformCardHeight,
  setUniformCardHeight,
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
  "sidebar-empty-lines",
  "working-shelf",
  "sidebar-usage-style",
  "project-grouping",
  "project-order",
  "sidebar-row-layout",
]);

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
    readonly icon?: ReactNode;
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
      className="inline-flex flex-row items-center gap-0.5 rounded-lg bg-muted p-0.5"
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
  resetAction,
  control,
}: {
  readonly id: string;
  readonly title: ReactNode;
  readonly resetAction?: ReactNode;
  readonly control: ReactNode;
}) {
  const ref = useSettingsSearchTarget<HTMLDivElement>(id);
  return (
    <div
      id={id}
      ref={ref}
      tabIndex={-1}
      data-slot="settings-row"
      className="@container/sidebar-row flex min-h-11 items-center justify-between gap-2 outline-none"
    >
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="flex shrink-0 items-center gap-1.5">
        {resetAction}
        {control}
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

  const stored = useClientSettings((client) => client.sidebarRowLayout);
  const profiles = useClientSettings((client) => client.sidebarRowProfiles);
  const folders = settings.boringSidebarEnabled;
  const input = { stored, profiles, folders };
  const rowLayout = readSidebarRows(input);
  const active = detectSidebarRowPreset(rowLayout, input);
  const organization = sidebarOrganization(folders, settings.sidebarWorkingShelfEnabled);
  const organizationRef = useSettingsSearchTarget<HTMLDivElement>("boring-sidebar");
  const templateRef = useSettingsSearchTarget<HTMLDivElement>("sidebar-row-layout");
  const [undo, setUndo] = useState<SidebarRowLayout[]>([]);
  const save = (next: SidebarRowLayout, reset = false) => {
    const result = saveSidebarRows(input, next, reset);
    void updateClientSettings({
      sidebarRowLayout: result.stored,
      sidebarRowProfiles: result.profiles,
      sidebarRowLayoutSetAt: localSidebarRowLayoutSetAt(),
    });
  };
  const resetTemplate = () =>
    save(applySidebarRowPreset(rowLayout, DEFAULT_SIDEBAR_ROW_PRESET_ID, input), true);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const searchTargetId = useSettingsSearchTargetId();
  const phone = useMediaQuery("max-sm");
  const [showSidebar, setShowSidebar] = useState(
    () => phone && searchTargetId !== null && LEVEL_1_SEARCH_TARGET_IDS.has(searchTargetId),
  );
  const [lastSearchTargetId, setLastSearchTargetId] = useState<string | null>(searchTargetId);
  if (searchTargetId !== lastSearchTargetId) {
    setLastSearchTargetId(searchTargetId);
    if (searchTargetId !== null && LEVEL_1_SEARCH_TARGET_IDS.has(searchTargetId)) {
      if (phone) setShowSidebar(true);
      setIsCustomizing(false);
    }
  }

  const lastEnabledProjectGroupingMode = useRef<SidebarProjectGroupingMode>(
    readLastEnabledProjectGroupingMode(),
  );
  const sensorRef = useRef<SidebarPointerSensor | null>(null);
  const sectionTargetRef = useSettingsSearchTarget<HTMLElement>("sidebar");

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

  const controls = (
    <div
      data-testid="sidebar-appearance-card"
      className={cn(
        "grid bg-background",
        !phone &&
          "overflow-hidden rounded-xl border border-border/80 @min-[48rem]/sidebar-card:grid-cols-[minmax(0,1fr)_clamp(18rem,36%,23rem)]",
      )}
    >
      <div className="min-w-0 px-3 py-4 @min-[28rem]/sidebar-card:px-6">
        {isCustomizing ? (
          <>
            <div className="mb-3 flex min-h-8 items-center gap-2">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Back`}
                onClick={() => {
                  sensorRef.current?.cancel();
                  setIsCustomizing(false);
                }}
              >
                <ArrowLeftIcon />
              </Button>
              <h3 className="mr-auto text-sm font-medium">{gt`Custom template`}</h3>
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Undo`}
                disabled={!undo.length}
                onClick={() => {
                  const last = undo.at(-1);
                  if (last) {
                    save(last);
                    setUndo(undo.slice(0, -1));
                  }
                }}
              >
                <Undo2Icon />
              </Button>
              <Button
                size="sm"
                variant="ghost-muted"
                onClick={() => {
                  setUndo([...undo.slice(-24), rowLayout]);
                  resetTemplate();
                }}
              >
                <RotateCcwIcon />
                {gt`Reset`}
              </Button>
            </div>
            <SidebarRowLanesEditor
              layout={rowLayout}
              onChangeLayout={(next) => {
                setUndo([...undo.slice(-24), rowLayout]);
                save(next);
              }}
              sensorRef={sensorRef}
              boringSidebarEnabled={folders}
            />
          </>
        ) : (
          <>
            <div
              ref={organizationRef}
              id="boring-sidebar"
              tabIndex={-1}
              className="mb-2 outline-none"
            >
              <div className="mb-2 flex h-8 items-center justify-between">
                <h3 className="text-sm font-medium">{gt`Thread organization`}</h3>
                {organization !== "working" ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset thread organization to default`}
                    onClick={() =>
                      updateSettings({
                        boringSidebarEnabled: false,
                        sidebarWorkingShelfEnabled: true,
                      })
                    }
                  />
                ) : null}
              </div>
              <SidebarRowStylePicker
                title={gt`Thread organization`}
                options={ORGANIZATIONS}
                value={organization}
                onSelect={(value) =>
                  updateSettings({
                    boringSidebarEnabled: value === "projects",
                    sidebarWorkingShelfEnabled: value === "working",
                  })
                }
              />
            </div>
            <div
              ref={templateRef}
              id="sidebar-row-layout"
              tabIndex={-1}
              className="mb-2 outline-none"
            >
              <div className="mb-2 flex h-8 items-center justify-between">
                <h3 className="text-sm font-medium">{gt`Thread template`}</h3>
                {active !== DEFAULT_SIDEBAR_ROW_PRESET_ID ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset thread template`}
                    onClick={resetTemplate}
                  />
                ) : null}
              </div>
              <SidebarRowStylePicker
                title={gt`Thread template`}
                options={TEMPLATE_IDS.map((id) => ({ id, label: TEMPLATE_LABELS[id] }))}
                value={active}
                onSelect={(id) => {
                  if (id === "custom") {
                    const custom = readSidebarRows(input, true);
                    if (active !== "custom" && detectSidebarRowPreset(custom, input) === "custom")
                      save(custom);
                    setUndo([]);
                    setIsCustomizing(true);
                  } else save(applySidebarRowPreset(rowLayout, id, input));
                }}
              />
            </div>
            <SidebarSettingRow
              {...setting("sidebar-empty-lines")}
              control={
                <SidebarSegmentedControl
                  ariaLabel={gt`Empty rows`}
                  value={isUniformCardHeight(rowLayout) ? "keep" : "collapse"}
                  options={[
                    { value: "collapse", label: gt`Auto-collapse` },
                    { value: "keep", label: gt`Keep empty rows` },
                  ]}
                  onChange={(next) => save(setUniformCardHeight(rowLayout, next === "keep"))}
                />
              }
            />
            <SidebarSettingRow
              {...setting("project-grouping")}
              title={gt`Merge the same repository across environments`}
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
              resetAction={
                settings.sidebarProjectSortOrder !==
                DEFAULT_UNIFIED_SETTINGS.sidebarProjectSortOrder ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset project order to default`}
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
                    className="w-auto max-w-[52cqw] @min-[24rem]/sidebar-row:min-w-44!"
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
              {...setting("sidebar-usage-style")}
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
          </>
        )}
      </div>
      {!phone ? (
        <SidebarPreviewStage
          boringSidebarEnabled={folders}
          workingShelfEnabled={settings.sidebarWorkingShelfEnabled}
          projectGroupingEnabled={isProjectGroupingEnabled(settings.sidebarProjectGroupingMode)}
          projectSortOrder={settings.sidebarProjectSortOrder}
          sidebarUsageStyle={settings.sidebarUsageStyle}
          rowLayout={rowLayout}
        />
      ) : null}
    </div>
  );
  if (phone) {
    const summary = [
      m(ORGANIZATIONS.find((option) => option.id === organization)!.label),
      m(TEMPLATE_LABELS[active]),
    ].join(" · ");
    return (
      <section id="sidebar" ref={sectionTargetRef} tabIndex={-1} className="outline-none">
        <button
          type="button"
          aria-label={gt`Customize sidebar`}
          onClick={() => setShowSidebar(true)}
          className="flex min-h-12 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-muted"
        >
          <span className="shrink-0 font-medium">{gt`Customize sidebar`}</span>
          <span className="ms-auto truncate text-muted-foreground">{summary}</span>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
        <Dialog
          open={showSidebar}
          onOpenChange={(open) => {
            if (!open && isCustomizing) setIsCustomizing(false);
            else setShowSidebar(open);
          }}
        >
          <DialogPopup showCloseButton={false} className="h-full overflow-y-auto">
            <div className="@container/sidebar-card">
              <div className={isCustomizing ? "sr-only" : "flex items-center gap-2 px-3 pt-3"}>
                {!isCustomizing ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={gt`Back`}
                    onClick={() => setShowSidebar(false)}
                  >
                    <ArrowLeftIcon />
                  </Button>
                ) : null}
                <DialogTitle>
                  {isCustomizing ? gt`Custom template` : gt`Customize sidebar`}
                </DialogTitle>
              </div>
              {controls}
            </div>
          </DialogPopup>
        </Dialog>
      </section>
    );
  }
  return (
    <section
      id="sidebar"
      ref={sectionTargetRef}
      tabIndex={-1}
      className="@container/sidebar-card space-y-3 outline-none"
    >
      <div data-settings-scroll-target className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">{gt`Customize sidebar`}</h2>
      </div>
      {controls}
    </section>
  );
}
