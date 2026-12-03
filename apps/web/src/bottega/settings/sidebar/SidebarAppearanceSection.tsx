/**
 * [INPUT]: Scoped sidebar settings, settings search targets, playSettleConfetti, and SidebarPreviewStage.
 * [OUTPUT]: SidebarAppearanceSection — unified Appearance hero card combining layout tabs, sliding sidebar settings, and live preview.
 * [POS]: Top section of AppearanceSettingsPanel; consolidates sidebar layout and sidebar preferences in one guided card.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarProjectGroupingMode } from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS, SidebarProjectSortOrder } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import { FolderIcon, InboxIcon, PartyPopperIcon } from "lucide-react";
import { type ReactNode, useRef } from "react";

import { playSettleConfetti } from "~/bottega/sidebar/confetti/settleConfetti";
import {
  isProjectGroupingEnabled,
  projectGroupingModeFromToggle,
  readLastEnabledProjectGroupingMode,
  rememberEnabledProjectGroupingMode,
} from "~/components/settings/SettingsPanels.logic";
import { SettingResetButton, useSettingsSearchTarget } from "~/components/settings/settingsLayout";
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
import { cn } from "~/lib/utils";
import { SidebarPreviewStage } from "./SidebarPreviewStage";

const SIDEBAR_PROJECT_SORT_ORDER_LABELS: Record<SidebarProjectSortOrder, string> = {
  updated_at: msg("Last user message"),
  created_at: msg("Created at"),
  manual: msg("Manual"),
};
const isSidebarProjectSortOrder = Schema.is(SidebarProjectSortOrder);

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

function SidebarDetailRows({
  mode,
  active,
  onTryConfetti,
  onToggleProjectGrouping,
}: {
  readonly mode: "inbox" | "folders";
  readonly active: boolean;
  readonly onTryConfetti: () => void;
  readonly onToggleProjectGrouping: (checked: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const isFolders = mode === "folders";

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
            "Show folder threads on two lines: the title, then the branch, pull request, and agent.",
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
    </div>
  );
}

export function SidebarAppearanceSection() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const lastEnabledProjectGroupingMode = useRef<SidebarProjectGroupingMode>(
    readLastEnabledProjectGroupingMode(),
  );
  const sectionTargetRef = useSettingsSearchTarget<HTMLElement>("sidebar");
  const layoutTargetRef = useSettingsSearchTarget<HTMLDivElement>("boring-sidebar");

  const isFolders = settings.boringSidebarEnabled;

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
            "Decide whether attention or project boundaries lead. Switch anytime, and your threads stay intact.",
          )}
        </p>
      </div>

      {/* Unified A+ split card: keeps controls horizontal beside the preview down to 44rem card width. */}
      <div
        id="boring-sidebar"
        ref={layoutTargetRef}
        tabIndex={-1}
        data-testid="sidebar-appearance-card"
        className="grid overflow-hidden rounded-xl border border-border/60 bg-background outline-none @min-[44rem]/sidebar-card:grid-cols-[minmax(24rem,1fr)_minmax(18.5rem,20.5rem)]"
      >
        <div className="flex min-w-0 flex-col bg-background">
          <div
            role="radiogroup"
            aria-label={gt("Sidebar layout")}
            className="grid grid-cols-2 border-b border-border/60 bg-muted/35"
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

          <div className="overflow-hidden bg-background">
            <div
              className={cn(
                "flex w-[200%] will-change-transform motion-safe:transition-transform motion-safe:duration-350 motion-safe:ease-(--ease-drawer)",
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
                  active={!isFolders}
                  onTryConfetti={() => void playSettleConfetti()}
                  onToggleProjectGrouping={handleToggleProjectGrouping}
                />
              </div>
              <div
                aria-hidden={!isFolders}
                inert={!isFolders ? true : undefined}
                className="w-1/2 shrink-0"
              >
                <SidebarDetailRows
                  mode="folders"
                  active={isFolders}
                  onTryConfetti={() => void playSettleConfetti()}
                  onToggleProjectGrouping={handleToggleProjectGrouping}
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
        />
      </div>
    </section>
  );
}
