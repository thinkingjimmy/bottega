/**
 * [INPUT]: Scoped cleanup settings, environment capabilities, feature visibility, settings links, and the cleanup results card.
 * [OUTPUT]: WorktreesDirectoryRow, useWorktreeCleanupSections, and StorageCleanupSections.
 * [POS]: Storage and worktree cleanup controls for the web and desktop settings pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { StorageCleanupSettings, WorktreeCleanupRules } from "@t3tools/contracts/settings";
// bottega: Apply the shared feature policy to the manual cleanup entry point.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { resolvePastedPath } from "@t3tools/shared/path";
import { resolveWorktreeCleanup } from "@t3tools/shared/projectSettings";
import { type ReactNode, useRef, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  atomCommandFailureMessage,
} from "@t3tools/client-runtime/state/runtime";
import { StorageCleanupResults } from "../../bottega/settings/StorageCleanupResults";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useDebouncedValue } from "../../state/queries";
import { AnimatedHeight } from "../AnimatedHeight";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { getMessages, msg, T, useGT, useMessages, plural } from "gt-react";

import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import {
  SettingResetButton,
  SettingsRow,
  SettingsSearchTarget,
  SettingsSection,
} from "./settingsLayout";
import { DatabaseStorageNotice } from "./DatabaseStorageNotice";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import type { ScopedSettingsTarget } from "./scopedSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useClearScopedSettings,
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";

export function WorktreesDirectoryRow() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { connectedEnvironments, targets } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["worktreesDirectory"]);
  const edited = useRef(false);
  const draft = useRef("");
  if (
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.worktreesDirectory !== true,
    )
  )
    return null;
  const scopeKey = targets.map((target) => target.environmentId).join(",");

  return (
    <SettingsRow
      {...setting("storage-worktrees-location")}
      description={gt`Folder where new worktrees are created, on any drive, such as D:\\worktrees or ~/worktrees. Existing worktrees stay where they are. Leave empty to use the Bottega home folder.`}
      serverScoped
      settingKeys={["worktreesDirectory"]}
      resetAction={
        mixed || settings.worktreesDirectory !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset worktree location to default`}
            onClick={() => updateSettings({ worktreesDirectory: "" })}
          />
        ) : null
      }
      control={
        <Input
          key={`${scopeKey}:${mixed}:${settings.worktreesDirectory}`}
          aria-label={gt`Worktree location`}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={mixed ? gt`Mixed` : gt`Default`}
          dir="ltr"
          defaultValue={mixed ? "" : settings.worktreesDirectory}
          onFocus={(event) => {
            draft.current = event.target.value;
          }}
          onChange={(event) => {
            edited.current = true;
            draft.current = resolvePastedPath(draft.current, event.target.value);
            event.target.value = draft.current;
          }}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (edited.current && (mixed || value !== settings.worktreesDirectory))
              updateSettings({ worktreesDirectory: value });
            edited.current = false;
          }}
        />
      }
    />
  );
}

type SaveOptions = Parameters<ReturnType<typeof useUpdateScopedSettings>>[1];

function RetentionControl({
  label,
  value,
  onChange,
  minimum = 1,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null, onFailed: () => void) => void;
  minimum?: number;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(value);
  const [savedValue, setSavedValue] = useState(value);
  // Saving an age can start a cleanup sweep, so turning a rule on only opens a draft, saved by
  // Enter or by focus leaving the row. While its first save is in flight this holds that submission.
  const [enabling, setEnabling] = useState<"draft" | "edited" | { days: number } | null>(null);
  // Holds an age until Enter or focus leaves the row: one edited before focus moved to the
  // switch, so switching off never saves it first, or one stepped toward a rule's first age,
  // so raising it from 8 never saves a shorter age on the way.
  const [held, setHeld] = useState(false);
  // Hides a saved rule's age once it is switched off, so no blur can save it after null.
  const [switchedOff, setSwitchedOff] = useState(false);
  const [edited, setEdited] = useState(false);
  // Base UI NumberField keeps unparseable text (""/"+") internally, so Escape remounts it.
  const [resetKey, setResetKey] = useState(0);
  if (savedValue !== value) {
    setSavedValue(value);
    setDraft(value);
    setEnabling(null);
    setHeld(false);
    setSwitchedOff(false);
  }
  const pending = typeof enabling === "object" ? enabling : null;
  const on = (value !== null && !switchedOff) || enabling !== null;
  if (!on && edited) setEdited(false);
  const row = useRef<HTMLDivElement>(null);
  const refocusInput = useRef(false);

  const commit = (next: number) => {
    const days = Math.min(3650, Math.max(minimum, Math.round(next)));
    setDraft(days);
    setHeld(false);
    if (days === pending?.days) return;
    if (value !== null) {
      onChange(days, () => {});
      return;
    }
    const submission = { days };
    setEnabling(submission);
    onChange(days, () => setEnabling((current) => (current === submission ? null : current)));
  };

  const switchOff = () => {
    setDraft(value);
    setHeld(false);
    setEnabling(null);
    if (value === null && pending === null) return;
    setSwitchedOff(true);
    onChange(null, () => setSwitchedOff(false));
  };

  return (
    <div
      ref={row}
      className="flex items-center gap-3"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        const untouched = enabling === "draft";
        // Another window taking focus leaves the field active, and is not a choice of the shown age.
        if (untouched && event.target === event.target.ownerDocument.activeElement) return;
        if ((held || untouched) && draft !== null) commit(draft);
        else setEnabling((current) => (typeof current === "string" ? null : current));
      }}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          (!held && !edited && typeof enabling !== "string")
        ) {
          return;
        }
        // An unhandled Escape closes the settings page.
        event.preventDefault();
        event.stopPropagation();
        setDraft(pending?.days ?? value);
        setHeld(false);
        setEdited(false);
        setEnabling((current) => (typeof current === "string" ? null : current));
        if (edited && typeof enabling !== "string") {
          refocusInput.current = event.target instanceof HTMLInputElement;
          setResetKey((current) => current + 1);
        }
      }}
    >
      {/* bottega: The switch conveys retention state while the days field is hidden. */}
      {on && (
        <NumberField
          key={resetKey}
          value={draft}
          min={minimum}
          max={3650}
          step={1}
          size="sm"
          className="w-auto"
          onValueChange={(next, { reason }) => {
            setDraft(next);
            if (reason === "input-paste") setEdited(true);
            setEnabling((current) => (current === "draft" ? "edited" : current));
          }}
          onValueCommitted={(next, { reason, event }) => {
            setEdited(false);
            if (next === null) setDraft(value);
            else if (
              reason === "input-blur"
                ? event instanceof FocusEvent &&
                  event.relatedTarget instanceof Node &&
                  row.current?.contains(event.relatedTarget)
                : value === null
            ) {
              setDraft(next);
              setHeld(true);
            } else commit(next);
          }}
        >
          <NumberFieldGroup>
            <NumberFieldDecrement aria-label={gt`Decrease ${{ label }}`} />
            <NumberFieldInput
              ref={(node) => {
                if (!node || !refocusInput.current) return;
                refocusInput.current = false;
                node.focus();
                node.select();
              }}
              aria-label={gt`${{ label }} in days`}
              autoFocus={value === null}
              size={5}
              className="w-auto grow-0 text-right"
              // Any typed or pasted edit replaces a held or untouched age: NumberField commits it on
              // blur itself, and text it cannot parse yet must not leave that age to be saved.
              onChange={() => {
                setHeld(false);
                setEnabling((current) => (current === "draft" ? "edited" : current));
                setEdited(true);
              }}
              onPaste={() => setHeld(false)}
              onBlur={() => setEdited(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) {
                  // Base UI's Escape dismiss skips isComposing, not a bare keyCode 229 from an IME.
                  if (event.key === "Escape") event.stopPropagation();
                  return;
                }
                // Blurring lets NumberField parse the visible text and commit it once. It skips an
                // unedited value, so the row's blur saves an untouched draft.
                commitNumberFieldOnEnter(event);
              }}
            />
            <span aria-hidden="true" className="self-center pr-2 text-xs">
              {gt`${plural({ count: draft ?? 0 }, { one: "day", other: "days" })}`}
            </span>
            <NumberFieldIncrement aria-label={gt`Increase ${{ label }}`} />
          </NumberFieldGroup>
        </NumberField>
      )}
      <Switch
        aria-label={label}
        checked={on}
        // Keeps focus in the age field, so switching off never commits an edited age first.
        onMouseDown={(event) => event.preventDefault()}
        onCheckedChange={(enabled) => {
          if (enabled) {
            setDraft(8);
            setEnabling("draft");
          } else switchOff();
        }}
      />
    </div>
  );
}

const KEEP_WHEN_LABELS = {
  "any-local-files": msg("Any local files"),
  "uncommitted-changes": msg("Uncommitted changes"),
  "tracked-changes": msg("Edited tracked files"),
} as const;

const storageCleanupReportsAtom = environmentAtomList(
  "web-storage-cleanup-reports",
  (environmentId) => serverEnvironment.storageCleanupReport({ environmentId, input: {} }),
);
const storageCleanupPermissionsAtom = environmentAtomList(
  "web-storage-cleanup-permissions",
  serverEnvironment.runStorageCleanup.permissionAtom,
);

// bottega: Put the manual cleanup action in the heading above the filterable report.
function CleanupSection() {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { connectedEnvironments } = useSettingsScope();
  const [pending, setPending] = useState(false);
  const run = useAtomCommand(serverEnvironment.runStorageCleanup);
  const supported = connectedEnvironments.filter(
    (environment) => environment.serverConfig?.environment.capabilities.storageCleanupRun === true,
  );
  const supportedIds = supported.map(({ environmentId }) => environmentId);
  const reports = useAtomValue(storageCleanupReportsAtom(environmentIdsKey(supportedIds)));
  const permissions = useAtomValue(storageCleanupPermissionsAtom(environmentIdsKey(supportedIds)));
  const state = supported.map((environment, index) => {
    const { environmentId } = environment;
    const query = reports[index]!;
    return {
      environmentId,
      label: settingsScopeEnvironmentLabel(environment, connectedEnvironments),
      allowed: permissions[index]!,
      report: query._tag === "Success" ? query.value : null,
      loading: query.waiting,
      failed: query._tag === "Failure",
    };
  });
  const hasRules = supported.some((environment) => {
    const settings = environment.serverConfig?.settings;
    if (!settings) return false;
    const enabled = (rules: WorktreeCleanupRules) =>
      rules.worktreeAfterDays !== null ||
      rules.worktreeSettledAfterDays !== null ||
      rules.worktreeOnMerge ||
      rules.worktreeOnDelete ||
      rules.worktreeUnchanged;
    return (
      settings.storageCleanup.browserArtifactsAfterDays !== null ||
      settings.storageCleanup.logsAfterDays !== null ||
      enabled(resolveWorktreeCleanup(settings, null)) ||
      Object.values(settings.projectSettingsOverrides).some(
        (override) =>
          override.worktreeCleanup?.mode === "custom" && enabled(override.worktreeCleanup.rules),
      )
    );
  });
  if (supported.length === 0) return null;
  const reportRuns = state.flatMap(({ environmentId, label, report }) =>
    report ? [{ environmentId, label, report }] : [],
  );
  const showMachineHeadings = supported.length > 1;
  const deleteNow = async () => {
    if (pending) return;
    setPending(true);
    await Promise.all(
      supported
        .filter((environment) =>
          state.some((entry) => entry.environmentId === environment.environmentId && entry.allowed),
        )
        .map(async (environment) => {
          const result = await run({ environmentId: environment.environmentId, input: {} });
          if (result._tag === "Success") {
            const failures = result.value.entries.filter((entry) => entry.outcome === "failed");
            if (failures.length > 0)
              toastManager.add({
                type: "error",
                title: gt`Cleanup failed on ${{ label: environment.label }}`,
                description: failures[0]!.reason,
              });
          } else if (!isAtomCommandInterrupted(result)) {
            toastManager.add({
              type: "error",
              title: gt`Could not run cleanup on ${{ label: environment.label }}`,
              description: atomCommandFailureMessage(result, await getMessages()),
            });
          }
        }),
    ).finally(() => setPending(false));
  };
  return (
    <SettingsSection
      id="storage-cleanup"
      title={gt`Cleanup`}
      headerAction={
        <SettingsSearchTarget {...setting("storage-delete-now")}>
          <Button
            variant="outline"
            size="sm"
            aria-describedby={hasRules ? undefined : "storage-cleanup-rule-hint"}
            disabled={pending || !hasRules || !state.some((entry) => entry.allowed)}
            onClick={() => void deleteNow()}
          >
            {pending ? gt`Deleting…` : gt`Delete now`}
          </Button>
        </SettingsSearchTarget>
      }
    >
      {hasRules ? (
        state
          .filter(({ report }) => report === null)
          .map(({ environmentId, label, failed, loading }) => (
            <p key={environmentId} className="px-3 py-3 text-xs text-muted-foreground sm:px-4">
              {showMachineHeadings ? `${label}: ` : null}
              {failed
                ? gt`Could not load the last run.`
                : loading
                  ? gt`Loading last run…`
                  : gt`Cleanup hasn't run yet.`}
            </p>
          ))
      ) : (
        <p
          id="storage-cleanup-rule-hint"
          className="px-3 py-3 text-xs text-muted-foreground sm:px-4"
        >
          {gt`Turn on a cleanup rule to use this.`}
        </p>
      )}
      {reportRuns.length > 0 && (
        <StorageCleanupResults reports={reportRuns} showMachineHeadings={showMachineHeadings} />
      )}
    </SettingsSection>
  );
}

function supportsStorageCleanup(
  environments: ReadonlyArray<{
    readonly serverConfig: {
      readonly environment: { readonly capabilities: { readonly storageCleanup?: boolean } };
    } | null;
  }>,
) {
  return environments.every(
    (environment) => environment.serverConfig?.environment.capabilities.storageCleanup === true,
  );
}

/** Narrows a mixed selection to the machines that support cleanup. */
function StorageCleanupScopeNotice() {
  const gt = useGT();
  const { connectedEnvironments } = useSettingsScope();
  return (
    <SettingsScopeNotice
      inline
      target="environment"
      eligibleEnvironmentIds={connectedEnvironments
        .filter(
          (environment) =>
            environment.serverConfig?.environment.capabilities.storageCleanup === true,
        )
        .map((environment) => environment.environmentId)}
    >
      {gt`Update the selected environments to use storage cleanup, or choose a machine that supports it.`}
    </SettingsScopeNotice>
  );
}

// bottega: Combine all worktree cleanup controls into one section for the Advanced disclosure.
export function useWorktreeCleanupSections() {
  const messages = useMessages();
  const setting = useSearchableSetting();
  const gt = useGT();
  const { scope, environments, connectedEnvironments, targets, target } = useSettingsScope();
  const scopedSettings = useScopedSettings();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const settings = {
    ...scopedSettings.storageCleanup,
    ...resolveWorktreeCleanup(scopedSettings, null),
  };
  const projectMode = (entry: ScopedSettingsTarget | null) =>
    entry?.sources.worktreeCleanup === "project"
      ? (entry.settings.worktreeCleanup?.mode ?? "inherit")
      : "inherit";
  const mode = projectMode(target);
  const mixedModes = targets.some((entry) => projectMode(entry) !== mode);
  const updateSettings = useUpdateScopedSettings();
  const clearSettings = useClearScopedSettings();
  const ruleStatus = (key: keyof StorageCleanupSettings) =>
    targets.some(
      (target) =>
        ({ ...target.settings.storageCleanup, ...resolveWorktreeCleanup(target.settings, null) })[
          key
        ] !== settings[key],
    )
      ? gt`Mixed across selected machines`
      : undefined;
  // A policy locks these through worktreeCleanup, which also reaches each project's own rules.
  const lockablePath = (key: keyof WorktreeCleanupRules) =>
    isProjectScope ? ["worktreeCleanup"] : ["worktreeCleanup", `storageCleanup.${key}`];
  const update = (patch: Partial<StorageCleanupSettings>, options?: SaveOptions) =>
    updateSettings({ storageCleanup: patch }, options);
  const updateWorktree = (patch: Partial<WorktreeCleanupRules>, options?: SaveOptions) =>
    isProjectScope
      ? updateSettings({ worktreeCleanup: { mode: "custom", rules: patch } }, options)
      : update(patch, options);

  let notice: ReactNode = null;
  if (
    isProjectScope &&
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.projectWorktreeCleanup !== true,
    )
  ) {
    notice = (
      <SettingsScopeNotice inline target="all">
        {gt`Update the selected machines to configure project worktree cleanup.`}
      </SettingsScopeNotice>
    );
  } else if (!supportsStorageCleanup(connectedEnvironments)) {
    notice = <StorageCleanupScopeNotice />;
  }
  const showRules = notice === null && (!isProjectScope || (!mixedModes && mode === "custom"));
  const showKeepWhen =
    showRules &&
    connectedEnvironments.every(
      (environment) =>
        environment.serverConfig?.environment.capabilities.storageCleanupRun === true,
    );
  const cleanupTitle = gt`Cleanup`;

  return {
    cleanup: (
      <SettingsSection
        id="storage-worktrees"
        title={cleanupTitle}
        variant={notice ? "plain" : "grouped"}
      >
        {notice ?? (
          <>
            {isProjectScope && (
              <SettingsRow
                title={gt`Automatic worktree cleanup`}
                description={
                  mode === "off"
                    ? gt`Keep this project's worktrees until you delete them manually.`
                    : mode === "custom"
                      ? gt`Use these rules for this project.`
                      : gt`Use each machine's worktree cleanup settings.`
                }
                serverScoped
                settingKeys={["worktreeCleanup"]}
                mixed={mixedModes}
                control={
                  <Select
                    value={mixedModes ? null : mode}
                    onValueChange={(next) => {
                      if (next === "inherit") clearSettings(["worktreeCleanup"]);
                      else if (next === "off") updateSettings({ worktreeCleanup: { mode: "off" } });
                      else if (next === "custom")
                        updateSettings({ worktreeCleanup: { mode: "custom", rules: {} } });
                    }}
                  >
                    <SelectTrigger size="sm" aria-label={gt`Automatic worktree cleanup`}>
                      <SelectValue>
                        {mixedModes
                          ? gt`Mixed`
                          : mode === "inherit"
                            ? gt`Inherit`
                            : mode === "off"
                              ? gt`Off`
                              : gt`Custom`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="end" alignItemWithTrigger={false}>
                      <SelectItem value="inherit">
                        <T>Inherit</T>
                      </SelectItem>
                      <SelectItem value="off">
                        <T>Off</T>
                      </SelectItem>
                      <SelectItem value="custom">
                        <T>Custom</T>
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                }
              />
            )}
            {showRules && (
              <>
                <SettingsRow
                  title={gt`Delete worktrees with deleted threads`}
                  status={ruleStatus("worktreeOnDelete")}
                  managedPaths={lockablePath("worktreeOnDelete")}
                  description={gt`Remove unused worktrees when active or archived threads are deleted. Worktrees with local changes are kept.`}
                  serverScoped={!isProjectScope}
                  control={
                    <Switch
                      aria-label={gt`Delete worktrees with deleted threads`}
                      checked={settings.worktreeOnDelete}
                      onCheckedChange={(worktreeOnDelete) => updateWorktree({ worktreeOnDelete })}
                    />
                  }
                />
                <SettingsRow
                  title={gt`Delete merged worktrees`}
                  status={ruleStatus("worktreeOnMerge")}
                  managedPaths={lockablePath("worktreeOnMerge")}
                  description={gt`Remove worktrees whose pull request is merged and whose commits are included in the default branch.`}
                  serverScoped={!isProjectScope}
                  control={
                    <Switch
                      aria-label={gt`Delete merged worktrees`}
                      checked={settings.worktreeOnMerge}
                      onCheckedChange={(worktreeOnMerge) => updateWorktree({ worktreeOnMerge })}
                    />
                  }
                />
                <SettingsRow
                  title={gt`Delete inactive worktrees`}
                  status={ruleStatus("worktreeAfterDays")}
                  managedPaths={lockablePath("worktreeAfterDays")}
                  description={gt`Remove worktrees after their threads have been inactive for this many days. Branches and thread history are kept.`}
                  serverScoped={!isProjectScope}
                  control={
                    <RetentionControl
                      label={gt`Delete inactive worktrees`}
                      value={settings.worktreeAfterDays}
                      onChange={(worktreeAfterDays, onFailed) =>
                        updateWorktree({ worktreeAfterDays }, { onFailed })
                      }
                    />
                  }
                />
                {connectedEnvironments.length > 0 &&
                  connectedEnvironments.every(
                    (environment) =>
                      environment.serverConfig?.environment.capabilities.settledWorktreeCleanup ===
                      true,
                  ) && (
                    <SettingsRow
                      title={gt`Delete settled worktrees`}
                      managedPaths={lockablePath("worktreeSettledAfterDays")}
                      status={[
                        ruleStatus("worktreeSettledAfterDays"),
                        environments.length > connectedEnvironments.length
                          ? gt`Offline machines will not get this setting`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(". ")}
                      description={gt`Remove worktrees this many days after their thread settles. Set 0 days to remove them at the next cleanup. Branches and thread history are kept.`}
                      serverScoped={!isProjectScope}
                      control={
                        <RetentionControl
                          label={gt`Delete settled worktrees`}
                          value={settings.worktreeSettledAfterDays}
                          minimum={0}
                          onChange={(worktreeSettledAfterDays, onFailed) =>
                            updateWorktree({ worktreeSettledAfterDays }, { onFailed })
                          }
                        />
                      }
                    />
                  )}
                <SettingsRow
                  title={gt`Delete unchanged worktrees`}
                  status={ruleStatus("worktreeUnchanged")}
                  managedPaths={lockablePath("worktreeUnchanged")}
                  description={gt`Remove worktrees with no commits beyond the default branch.`}
                  serverScoped={!isProjectScope}
                  control={
                    <Switch
                      aria-label={gt`Delete unchanged worktrees`}
                      checked={settings.worktreeUnchanged}
                      onCheckedChange={(worktreeUnchanged) => updateWorktree({ worktreeUnchanged })}
                    />
                  }
                />
                {showKeepWhen && (
                  <SettingsRow
                    {...setting("storage-worktree-keep-when")}
                    status={ruleStatus("worktreeKeepWhen")}
                    managedPaths={lockablePath("worktreeKeepWhen")}
                    description={
                      settings.worktreeKeepWhen === "any-local-files"
                        ? gt`Includes ignored files, except node_modules. Kept worktrees lose only node_modules.`
                        : settings.worktreeKeepWhen === "tracked-changes"
                          ? gt`Deletes untracked and ignored files, including .env. Kept worktrees lose only installed packages and build caches.`
                          : gt`Keeps edits and untracked files. Deletes ignored files, including .env. Kept worktrees lose only installed packages and build caches.`
                    }
                    serverScoped={!isProjectScope}
                    control={
                      <Select
                        value={ruleStatus("worktreeKeepWhen") ? null : settings.worktreeKeepWhen}
                        onValueChange={(next) => {
                          if (
                            next === "any-local-files" ||
                            next === "uncommitted-changes" ||
                            next === "tracked-changes"
                          )
                            updateWorktree({ worktreeKeepWhen: next });
                        }}
                      >
                        <SelectTrigger size="sm" aria-label={gt`Keep worktrees with local changes`}>
                          <SelectValue>
                            {ruleStatus("worktreeKeepWhen")
                              ? gt`Mixed`
                              : messages(KEEP_WHEN_LABELS[settings.worktreeKeepWhen])}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectPopup align="end" alignItemWithTrigger={false}>
                          <SelectItem value="any-local-files">
                            <T>Any local files</T>
                          </SelectItem>
                          <SelectItem value="uncommitted-changes">
                            <T>Uncommitted changes</T>
                          </SelectItem>
                          <SelectItem value="tracked-changes">
                            <T>Edited tracked files</T>
                          </SelectItem>
                        </SelectPopup>
                      </Select>
                    }
                  />
                )}
              </>
            )}
          </>
        )}
      </SettingsSection>
    ),
    searchTargetFallbacks: {
      "storage-worktree-keep-when": showKeepWhen ? undefined : "storage-worktrees",
    },
  };
}

/** Retention for logs and captures, and the manual cleanup run, which covers worktrees too. */
export function StorageCleanupSections() {
  const gt = useGT();
  const { scope, connectedEnvironments, targets } = useSettingsScope();
  const scopedSettings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const settings = scopedSettings.storageCleanup;
  const targetIdsKey = environmentIdsKey(targets.map((target) => target.environmentId).sort());
  const artifactsMixed =
    targets.length > 1 &&
    targets.some(
      (target) =>
        target.settings.storageCleanup.browserArtifactsAfterDays !==
        settings.browserArtifactsAfterDays,
    );
  const logsMixed =
    targets.length > 1 &&
    targets.some(
      (target) => target.settings.storageCleanup.logsAfterDays !== settings.logsAfterDays,
    );
  const settledArtifactsStatus = useDebouncedValue(`${targetIdsKey}:${artifactsMixed}`, 300);
  const settledLogsStatus = useDebouncedValue(`${targetIdsKey}:${logsMixed}`, 300);
  const artifactsStatus =
    targets.length > 1 && settledArtifactsStatus === `${targetIdsKey}:true`
      ? gt`Mixed across selected machines`
      : undefined;
  const logsStatus =
    targets.length > 1 && settledLogsStatus === `${targetIdsKey}:true`
      ? gt`Mixed across selected machines`
      : undefined;
  if (scope.kind === "project" || scope.kind === "checkout") return null;
  const update = (patch: Partial<StorageCleanupSettings>, options: SaveOptions) =>
    updateSettings({ storageCleanup: patch }, options);
  const databaseStorageNotice = (
    <DatabaseStorageNotice
      environments={connectedEnvironments.filter(
        (environment) =>
          environment.serverConfig?.environment.capabilities.databaseStorage === true,
      )}
    />
  );
  if (!supportsStorageCleanup(connectedEnvironments)) {
    return (
      <>
        <SettingsSection id="storage-artifacts" title={gt`Artifacts and logs`} variant="plain">
          <StorageCleanupScopeNotice />
        </SettingsSection>
        {databaseStorageNotice}
      </>
    );
  }

  // Machines report their databases after the page renders, so the notice goes last to push nothing down.
  return (
    <>
      <SettingsSection id="storage-artifacts" title={gt`Artifacts and logs`}>
        <AnimatedHeight>
          <SettingsRow
            title={gt`Delete old browser artifacts`}
            status={artifactsStatus}
            managedPaths={["storageCleanup.browserArtifactsAfterDays"]}
            description={gt`Delete saved browser captures after this many days. Older capture links will no longer open.`}
            serverScoped
            control={
              <RetentionControl
                label={gt`Delete old browser artifacts`}
                value={settings.browserArtifactsAfterDays}
                onChange={(browserArtifactsAfterDays, onFailed) =>
                  update({ browserArtifactsAfterDays }, { onFailed })
                }
              />
            }
          />
        </AnimatedHeight>
        <AnimatedHeight>
          <SettingsRow
            title={gt`Delete old rotated logs`}
            status={logsStatus}
            managedPaths={["storageCleanup.logsAfterDays"]}
            description={gt`Delete inactive rotated log files after this many days. Current logs are kept.`}
            serverScoped
            control={
              <RetentionControl
                label={gt`Delete old rotated logs`}
                value={settings.logsAfterDays}
                onChange={(logsAfterDays, onFailed) => update({ logsAfterDays }, { onFailed })}
              />
            }
          />
        </AnimatedHeight>
      </SettingsSection>
      {/* bottega: Hide the manual cleanup action and report together. */}
      {!isHidden("manual-storage-cleanup") ? <CleanupSection /> : null}
      {databaseStorageNotice}
    </>
  );
}
