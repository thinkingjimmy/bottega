/**
 * [INPUT]: Settings scope, optional page header, server defaults, and settings UI controls.
 * [OUTPUT]: Settings pages, card-aligned headings, rows, and reset controls.
 * [POS]: Shared layout and value-source indicators for the Settings pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedSettingsAreMixed } from "@t3tools/client-runtime/scoped-settings";
import { SettingsGroup } from "./SettingsGroup";
import { textDirection } from "../../textDirection";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { usePrimaryEnvironmentId, usePrimaryEnvironment } from "../../state/environments";
import { useEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";
import { useServerConfigs } from "../../state/entities";
import { InfoIcon, Undo2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  createContext,
  type ComponentPropsWithoutRef,
  type ReactNode,
  useContext,
  useId,
} from "react";

// bottega: Group the default Settings heading, actions, and scope sentence in one Bottega component.
import { SettingsPageHeader } from "../../bottega/settings/SettingsPageHeader";
// bottega: Exclude environment-scoped Device hub and agent device access rows from generic Apply to all.
import { canApplySettingKeysToAll } from "../../bottega/settings/applyToAllGuards";
import {
  PRIMARY_SETTINGS_UNAVAILABLE_MESSAGE,
  usePrimarySettingsAvailable,
} from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { WorkspacePageContainer, type WorkspacePageWidth } from "../WorkspacePageContainer";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { settingsBreadcrumbLabel } from "./SettingsBreadcrumb";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useOptionalSettingsScope } from "./SettingsScopeContext";
import {
  isProjectScopedSettingKey,
  listProjectOverrides,
  overrideChangesField,
  type ProjectOverrideEntry,
  type ScopedSettingsTarget,
  scopedSettingsSource,
  type SettingField,
} from "./scopedSettings";
import { useClearProjectOverrides, useClearScopedSettings } from "./useScopedSettings";
import {
  isEnvironmentSettingCustomized,
  SettingInheritance,
  type SettingInheritanceState,
  type SettingOverridingProject,
} from "./SettingInheritance";

const EMPTY_SETTING_KEYS: readonly (keyof ServerSettings)[] = [];
const EMPTY_MANAGED_PATHS: readonly string[] = [];

declare module "@tanstack/react-router" {
  interface HistoryState {
    settingsTargetHighlight?: boolean;
  }
}

interface SettingsSearchTargetContextValue {
  readonly targetId: string | null;
  readonly highlightTarget: boolean;
  readonly onTargetHandled: () => void;
}

const noop = () => undefined;
const SettingsSearchTargetContext = createContext<SettingsSearchTargetContextValue>({
  targetId: null,
  highlightTarget: true,
  onTargetHandled: noop,
});

function SettingsSearchTargetProvider({
  targetId,
  highlightTarget = true,
  onTargetHandled = noop,
  children,
}: {
  targetId: string | null;
  highlightTarget?: boolean;
  onTargetHandled?: () => void;
  children: ReactNode;
}) {
  const value = { targetId, highlightTarget, onTargetHandled };
  return <SettingsSearchTargetContext value={value}>{children}</SettingsSearchTargetContext>;
}

let pendingTargetScroll: AbortController | undefined;

function scrollAndFocusSettingsTarget(target: HTMLElement, highlight = true): void {
  pendingTargetScroll?.abort();
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const markedScrollTarget =
    typeof target.querySelector === "function"
      ? target.querySelector<HTMLElement>(":scope > [data-settings-scroll-target]")
      : null;
  const scrollTarget =
    markedScrollTarget ??
    (target.tagName === "SECTION" && target.firstElementChild
      ? (target.firstElementChild as HTMLElement)
      : target);

  const scroll = () =>
    scrollTarget.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
    });
  scroll();
  const panel = target.parentElement?.closest<HTMLElement>(
    '[data-slot="collapsible-panel"][data-open]',
  );
  const heightTransition = () =>
    panel
      ?.getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSTransition && animation.transitionProperty === "height",
      );
  if (panel && (panel.hasAttribute("data-starting-style") || heightTransition())) {
    const controller = new AbortController();
    pendingTargetScroll = controller;
    const { signal } = controller;
    const finishScroll = () => {
      if (signal.aborted) return;
      controller.abort();
      if (
        panel.hasAttribute("data-open") &&
        target.isConnected &&
        document.activeElement === target
      ) {
        scroll();
      }
    };
    const waitForHeight = () => {
      const transition = heightTransition();
      if (transition) {
        void transition.finished.then(finishScroll, () => controller.abort());
      } else {
        finishScroll();
      }
    };
    // Base UI clears the starting style before the height transition finishes.
    if (panel.hasAttribute("data-starting-style")) {
      const observer = new MutationObserver(() => {
        if (!panel.hasAttribute("data-starting-style")) {
          observer.disconnect();
          waitForHeight();
        }
      });
      observer.observe(panel, { attributes: true, attributeFilter: ["data-starting-style"] });
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    } else {
      waitForHeight();
    }
    target.addEventListener("blur", () => controller.abort(), { once: true, signal });
  }
  target.focus({ preventScroll: true });
  target.classList.remove("settings-search-target-pulse");
  if (!highlight || prefersReducedMotion) return;
  void target.offsetWidth;
  target.classList.add("settings-search-target-pulse");
  target.addEventListener("blur", () => target.classList.remove("settings-search-target-pulse"), {
    once: true,
  });
}

export function useSettingsSearchTargetId(): string | null {
  return useContext(SettingsSearchTargetContext).targetId;
}

export function useSettingsSearchTarget<T extends HTMLElement>(id: string | undefined) {
  const { targetId, highlightTarget, onTargetHandled } = useContext(SettingsSearchTargetContext);
  const isSearchTarget = id !== undefined && id === targetId;
  const targetRef = (target: T | null) => {
    if (target && isSearchTarget) {
      scrollAndFocusSettingsTarget(target, highlightTarget);
      onTargetHandled();
    }
  };

  return targetRef;
}

export function SettingsSearchTarget({
  children,
  // `searchableSetting` names the target for search; as an HTML title it shows a native tooltip.
  title: _searchTitle,
  ...targetProps
}: ComponentPropsWithoutRef<"div">) {
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(targetProps.id);
  return (
    <div {...targetProps} ref={targetRef} tabIndex={targetProps.id ? -1 : targetProps.tabIndex}>
      {children}
    </div>
  );
}

// Settings pickers reuse composer controls but match the bordered selects beside them.
export const SETTINGS_PICKER_TRIGGER_CLASSNAME =
  "settings-dropdown min-w-0 max-w-none shrink-0 border-input bg-background font-normal text-foreground hover:bg-accent/50 dark:bg-input/32 [&_svg[data-composer-control-chevron]]:stroke-[1.75] [&_svg[data-composer-control-chevron]]:opacity-70";

export function PolicyTooltip({ children }: { readonly children: string }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        delay={200}
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={gt`Background policy details`}
          >
            <InfoIcon className="size-3.5" />
          </Button>
        }
      />
      <TooltipPopup side="top">{children}</TooltipPopup>
    </Tooltip>
  );
}

export function SettingsSection({
  title,
  hideTitle = false,
  icon,
  titleAction,
  headerAction,
  description,
  variant = "grouped",
  children,
  className,
  ...sectionProps
}: Omit<ComponentPropsWithoutRef<"section">, "title"> & {
  title: ReactNode;
  hideTitle?: boolean;
  icon?: ReactNode;
  titleAction?: ReactNode;
  headerAction?: ReactNode;
  /** A line under the title on what the section is for, when its rows don't say. */
  description?: ReactNode;
  variant?: "grouped" | "plain";
  children: ReactNode;
}) {
  const targetRef = useSettingsSearchTarget<HTMLElement>(sectionProps.id);

  return (
    <section
      {...sectionProps}
      ref={targetRef}
      tabIndex={sectionProps.id ? -1 : sectionProps.tabIndex}
      className={cn(!hideTitle && "space-y-2.5", className)}
    >
      {hideTitle ? (
        <h2 className="sr-only">{title}</h2>
      ) : (
        <div
          data-settings-scroll-target
          className={
            // bottega: The section heading and card share the same inline edges.
            "flex min-h-7 flex-wrap items-start justify-between gap-x-4 gap-y-1"
          }
        >
          <div className="flex min-w-0 items-center gap-1">
            <h2 className="flex min-h-7 items-center gap-2 text-base font-semibold text-foreground">
              {icon}
              <span dir={typeof title === "string" ? textDirection(title) : undefined}>
                {title}
              </span>
            </h2>
            {titleAction}
          </div>
          {/* bottega: Keep trailing actions aligned with the section edge when the header wraps. */}
          {headerAction ? (
            <div className="ms-auto flex min-h-7 min-w-7 items-center justify-end">
              {headerAction}
            </div>
          ) : null}
          {description ? (
            <p className="w-full text-xs text-muted-foreground empty:hidden">{description}</p>
          ) : null}
        </div>
      )}
      <SettingsGroup data-settings-scroll-target={hideTitle ? "" : undefined} variant={variant}>
        {children}
      </SettingsGroup>
    </section>
  );
}

export function SettingsUnavailableGroup({
  children,
  message,
}: {
  children: ReactNode;
  message?: ReactNode;
}) {
  if (message === undefined) return children;

  return (
    <div className="border-border/60 bg-muted/20 py-1.5">
      <div className="flex items-start gap-2 px-3 py-2 text-xs leading-relaxed text-muted-foreground sm:px-4">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <p>{message}</p>
      </div>
      <div className="[&_h3]:opacity-64 [&_p]:opacity-64">{children}</div>
    </div>
  );
}

function projectOverrides(
  context: ReturnType<typeof useOptionalSettingsScope>,
  scopedKeys: ReadonlyArray<keyof ServerSettings>,
  field: SettingField | undefined,
): SettingOverridingProject[] {
  if (context === null || scopedKeys.length === 0) return [];
  return listProjectOverrides(context.connectedEnvironments, scopedKeys, field).flatMap((entry) => {
    const group = context.groups.find((candidate) =>
      candidate.memberProjects.some(
        (member) => member.environmentId === entry.environmentId && member.id === entry.projectId,
      ),
    );
    if (!group) return [];
    return [
      {
        ...entry,
        label: group.displayName,
        open: () =>
          context.selectScope({
            project: group.projectKey,
            ...(context.search.machine ? { machine: context.search.machine } : {}),
          }),
      },
    ];
  });
}

export function SettingsRow({
  title,
  description,
  status,
  resetAction,
  onResetOverride,
  control,
  renderControl,
  serverScoped = false,
  devicePreference = false,
  settingKeys = EMPTY_SETTING_KEYS,
  managedPaths = EMPTY_MANAGED_PATHS,
  settingField,
  mixed: mixedOverride,
  managed,
  compact = false,
  children,
  className,
  ...rowProps
}: Omit<ComponentPropsWithoutRef<"div">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  resetAction?: ReactNode;
  onResetOverride?: () => void;
  control?: ReactNode;
  /** An inspector can show the reason inside its UI and keep its read actions available. */
  renderControl?: (readOnlyReason: string | undefined) => ReactNode;
  serverScoped?: boolean;
  /** Saved on this device, so a project cannot override it and the row is read-only there. */
  devicePreference?: boolean;
  settingKeys?: readonly (keyof ServerSettings)[];
  /** Dot paths inside a setting, such as `storageCleanup.logsAfterDays`, an administrator can lock. */
  managedPaths?: readonly string[];
  /** The fields of an object setting this row edits, shown in the value source popover. */
  settingField?: SettingField;
  mixed?: boolean;
  /** Why an administrator's policy turns this row's control off, from the contract's denial helpers. */
  managed?: string | undefined;
  // bottega: Keep split-pane detail rows horizontal at narrower container widths.
  compact?: boolean;
  children?: ReactNode;
}) {
  const gt = useGT();
  const targetRef = useSettingsSearchTarget<HTMLDivElement>(rowProps.id);
  const titleId = useId();
  const {
    reason: inertReason,
    unavailable,
    writable,
    context,
    canWriteSettings,
    isProjectScope,
    scopedKeys,
  } = useSettingsControlLock({
    serverScoped,
    devicePreference,
    settingKeys,
    managedPaths,
    managed,
  });
  const clearOverrides = useClearScopedSettings();
  const clearProjectOverrides = useClearProjectOverrides();
  const mixed =
    mixedOverride ?? (context !== null && scopedSettingsAreMixed(context.targets, settingKeys));
  const environmentSettingsById = new Map(
    (context?.connectedEnvironments ?? []).flatMap((environment) =>
      environment.serverConfig
        ? [[environment.environmentId, environment.serverConfig.settings] as const]
        : [],
    ),
  );
  // A project override that leaves this row's fields alone is inherited for this row.
  const source =
    context && isProjectScope
      ? scopedSettingsSource(
          context.targets.map((target) => ({
            sources: Object.fromEntries(
              scopedKeys.map((key) => [
                key,
                target.sources[key] === "project" &&
                !overrideChangesField(
                  target.settings[key],
                  environmentSettingsById.get(target.environmentId)?.[key],
                  settingField,
                )
                  ? "environment"
                  : target.sources[key],
              ]),
            ) as ScopedSettingsTarget["sources"],
          })),
          scopedKeys,
        )
      : null;
  const inheritedFrom =
    source === "environment" && context?.scope.environmentIds.length === 1
      ? (context.environments.find(
          (environment) => environment.environmentId === context.scope.environmentIds[0],
        )?.label ?? null)
      : null;
  const overridingProjects = isProjectScope
    ? []
    : projectOverrides(context, scopedKeys, settingField);
  const renderedReset = !writable ? null : isProjectScope && scopedKeys.length > 0 ? (
    source === "project" || source === "mixed" ? (
      <SettingResetButton
        ariaLabel={
          typeof title === "string"
            ? gt`Reset ${{ title }} to default`
            : gt`Reset override to default`
        }
        tooltip={gt`Reset to inherited value`}
        onClick={() =>
          onResetOverride ? onResetOverride() : clearOverrides(scopedKeys, settingField)
        }
      />
    ) : null
  ) : (
    resetAction
  );
  // bottega: Editors with a read-only view use the same permissions as inline controls.
  const renderedControl = renderControl ? (
    renderControl(inertReason)
  ) : inertReason !== undefined && control ? (
    <SettingsInertControl
      reason={inertReason}
      labelledBy={titleId}
      className={
        compact
          ? "w-full @min-[24rem]/settings-row:w-auto"
          : "w-full @min-[32rem]/settings-row:w-auto"
      }
    >
      {control}
    </SettingsInertControl>
  ) : (
    control
  );
  const customized =
    context !== null &&
    settingKeys.some((key) =>
      context.targets.some((candidate) => {
        const environmentSettings = environmentSettingsById.get(candidate.environmentId);
        return (
          environmentSettings !== undefined &&
          isEnvironmentSettingCustomized(environmentSettings, key, settingField)
        );
      }),
    );
  const inheritance: { state: SettingInheritanceState; summary: string } = mixed
    ? { state: "mixed", summary: gt`Mixed across selected environments` }
    : source === "project"
      ? { state: "overridden", summary: gt`Overridden for this project` }
      : source === "t3.json"
        ? { state: "inherited", summary: gt`Inherited from the repository's t3.json` }
        : source === "environment" && scopedKeys.length > 0
          ? {
              state: "inherited",
              summary:
                inheritedFrom === null
                  ? gt`Inherited from environment`
                  : gt`Inherited from ${{ environment: inheritedFrom }}`,
            }
          : customized
            ? { state: "environment", summary: gt`Set on the environment` }
            : { state: "default", summary: gt`Built-in default` };
  const renderedInheritance =
    context && serverScoped && settingKeys.length > 0 ? (
      <SettingInheritance
        state={inheritance.state}
        summary={inheritance.summary}
        targets={context.targets}
        environments={context.connectedEnvironments}
        keys={settingKeys}
        field={settingField}
        // Actions save together with their shortcuts, on their own page.
        // bottega: Also exclude environment-scoped Device hub and agent device access rows backed by setup commands.
        canApplyToAll={writable && canApplySettingKeysToAll(settingKeys, isProjectScope)}
        overridingProjects={overridingProjects}
        {...(canWriteSettings
          ? {
              onClearOverrides: (entries: readonly ProjectOverrideEntry[]) =>
                clearProjectOverrides(entries, scopedKeys, settingField),
            }
          : {})}
      />
    ) : null;
  const renderedStatus = status;

  return (
    <div
      {...rowProps}
      ref={targetRef}
      tabIndex={rowProps.tabIndex ?? -1}
      data-slot="settings-row"
      className={cn(
        "group/settings-row @container/settings-row rounded-xl px-3 sm:px-4 aria-disabled:opacity-64 aria-disabled:[&_*]:text-muted-foreground",
        children ? "pt-3 pb-1" : "py-3",
        className,
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-3",
          // bottega: Split-pane detail rows stay horizontal once the card clears 24rem.
          compact
            ? "@min-[24rem]/settings-row:grid @min-[24rem]/settings-row:grid-cols-[minmax(0,1fr)_auto] @min-[24rem]/settings-row:items-center @min-[24rem]/settings-row:gap-6"
            : "@min-[32rem]/settings-row:grid @min-[32rem]/settings-row:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]/settings-row:items-center @min-[32rem]/settings-row:gap-8",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-h-5 items-center gap-1.5">
            <h3 id={titleId} className="min-w-0 text-sm font-medium text-foreground">
              {title}
            </h3>
            {renderedReset ? (
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                {renderedReset}
              </span>
            ) : null}
            {renderedInheritance ? (
              <span
                className={cn(
                  "inline-flex h-5 w-5 shrink-0 items-center justify-center",
                  // bottega: Surface values customized on an environment before interaction.
                  inheritance.state === "default" &&
                    overridingProjects.length === 0 &&
                    "opacity-0 group-hover/settings-row:opacity-100 has-focus-visible:opacity-100 has-data-popup-open:opacity-100",
                )}
              >
                {renderedInheritance}
              </span>
            ) : null}
          </div>
          {description ? (
            <p className="max-w-2xl text-pretty text-xs leading-normal text-muted-foreground">
              {description}
            </p>
          ) : null}
          {renderedStatus ? (
            <div className="pt-0.5 text-xs text-muted-foreground">{renderedStatus}</div>
          ) : null}
        </div>
        {renderedControl ? (
          <div
            className={cn(
              "flex w-full min-w-0 shrink-0 items-center gap-2",
              compact
                ? "@min-[24rem]/settings-row:w-auto @min-[24rem]/settings-row:justify-end @min-[24rem]/settings-row:[&_[data-slot=select-trigger]]:min-w-40"
                : "@min-[32rem]/settings-row:w-auto @min-[32rem]/settings-row:justify-end @min-[32rem]/settings-row:[&_[data-slot=select-trigger]]:min-w-40",
            )}
          >
            {renderedControl}
          </div>
        ) : null}
      </div>
      {unavailable && children ? (
        <div inert className="opacity-50">
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** Why a settings control can't act right now, or undefined when it can; shared with controls outside a `SettingsRow`. */
export function useSettingsControlLock({
  serverScoped = false,
  devicePreference = false,
  settingKeys = EMPTY_SETTING_KEYS,
  managedPaths = EMPTY_MANAGED_PATHS,
  managed,
}: {
  serverScoped?: boolean | undefined;
  devicePreference?: boolean | undefined;
  settingKeys?: readonly (keyof ServerSettings)[] | undefined;
  managedPaths?: readonly string[] | undefined;
  managed?: string | undefined;
}) {
  const gt = useGT();
  const primarySettingsAvailable = usePrimarySettingsAvailable();
  const context = useOptionalSettingsScope();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const primaryEnvironment = usePrimaryEnvironment();
  const primaryCanWrite = useEnvironmentScope(primaryEnvironmentId, AuthSettingsWriteScope);
  const writableIds = useEnvironmentsWithScope(
    context?.connectedEnvironments ?? [],
    AuthSettingsWriteScope,
  );
  const canWriteSettings = context
    ? context.connectedEnvironments.length > 0 &&
      context.connectedEnvironments.every((target) => writableIds.has(target.environmentId))
    : primaryCanWrite;
  const serverConfigs = useServerConfigs();
  // An administrator's lock on any target wins over every other reason a control is inert.
  const lockablePaths = [...settingKeys, ...managedPaths];
  const managedBy =
    lockablePaths.length === 0
      ? undefined
      : (context
          ? context.connectedEnvironments.map((environment) => environment.serverConfig)
          : [primaryEnvironmentId === null ? undefined : serverConfigs.get(primaryEnvironmentId)]
        )
          .map((config) => config?.managedPolicy)
          .find(
            (policy) =>
              policy !== undefined &&
              lockablePaths.some((path) => isManagedSettingPath(policy, path)),
          )?.organization;
  const isProjectScope =
    context !== null && (context.scope.kind === "project" || context.scope.kind === "checkout");
  const scopedKeys = settingKeys.filter(isProjectScopedSettingKey);
  const environmentWide = isProjectScope && serverScoped && scopedKeys.length === 0;
  const deviceReadOnly = isProjectScope && devicePreference && !context.deviceOnly;
  const unavailable =
    serverScoped &&
    (!canWriteSettings ||
      !(context ? context.connectedEnvironments.length > 0 : primarySettingsAvailable));
  const lackingPermissionMessage = () => {
    const environments = context
      ? context.connectedEnvironments
          .filter((target) => !writableIds.has(target.environmentId))
          .map((target) => target.label)
          .join(", ")
      : primaryEnvironment?.label;
    return environments
      ? gt`This connection lacks permission to change settings on ${{ environments }}.`
      : context
        ? gt`This connection lacks permission to change settings on the selected environment.`
        : gt`This connection lacks permission to change settings on the primary environment.`;
  };
  const reason =
    managed ??
    (managedBy !== undefined
      ? gt`Managed by ${{ organization: managedBy }}.`
      : unavailable
        ? !(context ? context.connectedEnvironments.length > 0 : primarySettingsAvailable)
          ? context?.configPending
            ? gt`Loading…`
            : context && (context.environments.length > 0 || primarySettingsAvailable)
              ? gt`Reconnect the selected environment to change this setting.`
              : PRIMARY_SETTINGS_UNAVAILABLE_MESSAGE
          : lackingPermissionMessage()
        : environmentWide
          ? gt`Environment-wide setting. Select All projects to change it.`
          : deviceReadOnly
            ? gt`Saved on this device. Select All projects to change it.`
            : undefined);
  return {
    reason,
    unavailable,
    writable:
      !unavailable &&
      !environmentWide &&
      !deviceReadOnly &&
      managedBy === undefined &&
      managed === undefined,
    context,
    canWriteSettings,
    isProjectScope,
    scopedKeys,
  };
}

/** Makes a locked settings control inert and shows why on hover and keyboard focus. */
export function SettingsInertControl({
  reason,
  labelledBy,
  className,
  children,
}: {
  reason: string;
  labelledBy?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <span
          tabIndex={0}
          role="group"
          aria-disabled="true"
          aria-labelledby={labelledBy}
          aria-description={reason}
          className={cn(
            "flex cursor-not-allowed items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            className,
          )}
        />
      }
      label={reason}
    >
      <div inert className={cn("flex items-center gap-2 opacity-50", className)}>
        {children}
      </div>
    </SharedTooltipTrigger>
  );
}

export function SettingResetButton({
  ariaLabel,
  tooltip,
  disabled = false,
  onClick,
}: {
  ariaLabel: string;
  tooltip?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-micro"
            variant="ghost-muted"
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              // A reset usually unmounts this button. Keep focus beside the setting, or focus
              // recovery sends it to the area's default control and scrolls that into view.
              event.currentTarget.parentElement
                ?.closest<HTMLElement>("[tabindex]")
                ?.focus({ preventScroll: true });
              onClick();
            }}
          >
            <Undo2Icon className="size-3" />
          </Button>
        }
      />
      <TooltipPopup side="top">{tooltip ?? gt`Reset to default`}</TooltipPopup>
    </Tooltip>
  );
}

// bottega: Pass page-level actions (such as Restore device defaults) into the in-content heading row.
const SettingsPageHeaderActionContext = createContext<ReactNode>(null);

export function SettingsPageHeaderActionProvider({
  action,
  children,
}: {
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPageHeaderActionContext value={action}>{children}</SettingsPageHeaderActionContext>
  );
}

/** Shown while the selected environment is connecting or its server config is still arriving. */
export function SettingsLoadingNotice() {
  return (
    <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner size="sm" tone="muted" aria-hidden />
      <T>Loading…</T>
    </p>
  );
}

export function SettingsPageContainer({
  children,
  className,
  header,
  headerAction,
  width = "readable",
  searchTargetFallbacks,
}: {
  children: ReactNode;
  className?: string;
  header?: ReactNode;
  // bottega: Allow a page to place actions directly in its heading row.
  headerAction?: ReactNode;
  width?: WorkspacePageWidth;
  searchTargetFallbacks?: Readonly<Record<string, string | undefined>>;
}) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const hash = useLocation({ select: (location) => location.hash });
  const highlightTarget = useLocation({
    select: (location) => location.state.settingsTargetHighlight !== false,
  });
  // bottega: Prefer a direct page headerAction over the route-level context action.
  const contextHeaderAction = useContext(SettingsPageHeaderActionContext);
  const resolvedHeaderAction = headerAction ?? contextHeaderAction;
  const sectionTitle = settingsBreadcrumbLabel(pathname);
  const targetId = hash.replace(/^#/, "") || null;
  const clearTargetHash = () => {
    void navigate({
      hash: "",
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  return (
    <SettingsSearchTargetProvider
      targetId={targetId === null ? null : (searchTargetFallbacks?.[targetId] ?? targetId)}
      highlightTarget={highlightTarget}
      onTargetHandled={clearTargetHash}
    >
      <div
        className="topbar-scroll-fade scrollbar-gutter-both flex-1 overflow-y-auto"
        data-settings-page-scroll
      >
        <WorkspacePageContainer
          width={width}
          className={cn(
            // bottega: Clear the floating sidebar trigger on mobile or collapsed desktop sidebar without a header bar.
            "gap-8 pt-8 max-md:pt-(--workspace-topbar-height) [[data-sidebar-state=collapsed]_&]:pt-(--workspace-topbar-height)",
            className,
          )}
        >
          {/* bottega: A page can supply a custom header; otherwise group title, actions, and scope in one header. */}
          {header ?? (
            <SettingsPageHeader sectionTitle={sectionTitle} headerAction={resolvedHeaderAction} />
          )}
          {children}
        </WorkspacePageContainer>
      </div>
    </SettingsSearchTargetProvider>
  );
}

export function scrollToSettingsTarget(
  targetId: string,
  { highlight = true }: { readonly highlight?: boolean } = {},
): boolean {
  const target = document.getElementById(targetId);
  if (!target) return false;
  scrollAndFocusSettingsTarget(target, highlight);
  return true;
}
