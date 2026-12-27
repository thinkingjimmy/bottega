// bottega: Apply the product feature policy at this entry point.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
// bottega: Experimental desktop top tab bar toggle in Labs.
import { TopTabBarLabRow } from "~/bottega/settings/TopTabBarLabRow";
// bottega: Secondary Labs setting for cross-project thread group placement under Multi-column.
import { MultiColumnGroupLabRow } from "~/bottega/settings/MultiColumnGroupLabRow";
// bottega: Desktop-only Labs toggle for View -> Use Custom Frontend.
import { CustomDesktopFrontendLabRow } from "~/bottega/settings/CustomDesktopFrontendLabRow";
import { msg } from "gt-react";
import {
  backgroundCompactionDescription,
  managedCapabilityDenial,
} from "@t3tools/client-runtime/contract-labels";
import { useAuth } from "@clerk/react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { FlaskConicalIcon } from "lucide-react";
import { useState } from "react";
import {
  AgentFeedbackMode,
  DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT,
  MAX_WORKFLOW_SKIPPED_RUNS_KEPT,
} from "@t3tools/contracts/settings";
import { T, useGT, useMessages } from "gt-react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { isElectron } from "~/env";
import {
  persistClientSettingsUpdate,
  useClientSettings,
  useClientSettingsHydrationStatus,
} from "~/hooks/useSettings";
import { isMacPlatform } from "~/lib/utils";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import { ScopedSwitch } from "./ScopedSwitch";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import { firstManagedDenial, usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { hasDesktopNotifications, hasNotificationSound } from "~/threadNotifications";
import { threadPopoutsSupported } from "~/threadPopoutStore";
import { useNotificationMode } from "./useNotificationMode";

/** Features still settling in. */
export function LabsSettingsPanel() {
  const hydrationStatus = useClientSettingsHydrationStatus();
  const accepted = useClientSettings((settings) => settings.labsWarningAccepted);
  // The settings behind the warning consume a link's #setting target, so the latest one is
  // kept and replayed on accept.
  const hash = useLocation({ select: (location) => location.hash });
  const [targetHash, setTargetHash] = useState(hash);
  if (hash !== "" && hash !== targetHash) setTargetHash(hash);
  if (hydrationStatus === "pending") return null;
  // bottega: Hide first-time Labs warning until approved by product owner.
  if (isHidden("labs-warning") || accepted) return <LabsSettings />;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div inert aria-hidden className="flex min-h-0 flex-1 flex-col opacity-40 blur-xs">
        <LabsSettings />
      </div>
      <LabsWarning targetHash={targetHash} />
    </div>
  );
}

/** Shown once per device so nobody turns on a Labs feature without knowing it is unfinished. */
function LabsWarning({ targetHash }: { readonly targetHash: string }) {
  const navigate = useNavigate();
  const gt = useGT();
  const accept = async () => {
    try {
      await persistClientSettingsUpdate((current) => ({ ...current, labsWarningAccepted: true }));
    } catch {
      toastManager.add({ type: "error", title: gt`Couldn't save. Try again.` });
      return;
    }
    if (targetHash !== "") void navigate({ to: ".", hash: targetHash, replace: true });
  };
  return (
    <div className="absolute inset-0 flex items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background/40 px-4 py-10">
      <section
        role="dialog"
        aria-labelledby="labs-warning-title"
        aria-describedby="labs-warning-description"
        className="dialog-glass w-full max-w-md rounded-2xl border p-6"
      >
        <FlaskConicalIcon className="size-6 text-muted-foreground" aria-hidden />
        <h2 id="labs-warning-title" className="mt-4 text-lg leading-tight font-semibold">
          <T>Labs features are not stable</T>
        </h2>
        <div id="labs-warning-description" className="mt-2 space-y-2 text-sm text-muted-foreground">
          <p>
            <T>
              Everything in Labs is still being built. Features here can change, break, or go away
              in any update, and some act on your threads and machines.
            </T>
          </p>
          <p>
            <T>Turn on only what you want to try. You can turn any of them off here later.</T>
          </p>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => void navigate({ to: "/settings/general" })}>
            <T>Go back</T>
          </Button>
          <Button autoFocus onClick={() => void accept()}>
            <T>I understand</T>
          </Button>
        </div>
      </section>
    </div>
  );
}

function LabsSettings() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="beta" title={gt`Beta`}>
        {/* bottega: Project folders sidebar layout moved to AppearanceSettingsPanel. */}
        {/* bottega: Experimental desktop top tab bar layout. */}
        <TopTabBarLabRow />
        {/* bottega: Thread groups stays hidden until Bottega decides on the feature. */}
        {!isHidden("thread-groups") ? <ThreadGroupsRow /> : null}
        {/* bottega: Thread group background tint stays hidden to keep the sidebar calm. */}
        {!isHidden("thread-groups") && !isHidden("thread-group-background-tint") ? (
          <ThreadGroupTintRow />
        ) : null}
        {/* bottega: Cross-project thread group placement for Project folders sidebar under Multi-column. */}
        <MultiColumnGroupLabRow />
        <BroadcastModeRow />
        {/* bottega: Thread pop-out windows stays hidden until Bottega decides on the feature. */}
        {!isHidden("thread-popout-windows") && threadPopoutsSupported ? (
          <ThreadPopoutWindowsRow />
        ) : null}
        {/* bottega: Fold background updates stays hidden until Bottega decides on the feature. */}
        {!isHidden("fold-background-updates") ? <FoldBackgroundUpdatesRow /> : null}
        {/* bottega: Desktop-only Labs toggle for View -> Use Custom Frontend. */}
        <CustomDesktopFrontendLabRow />
        {/* Clerk is only mounted when this build has Bottega Connect. */}
        {!isHidden("guest-links") &&
          (hasCloudPublicConfig() ? <GuestLinksRowWithSignIn /> : <GuestLinksRow />)}
        {/* bottega: Workflows have no entry until the page has Bottega's design. */}
        {!isHidden("workflows") ? (
          <>
            <WorkflowsRow />
            <WorkflowSkippedRunsRow />
          </>
        ) : null}
        {/* bottega: Background compaction stays hidden until Bottega decides on the feature. */}
        {!isHidden("background-compaction") ? <BackgroundCompactionRow /> : null}
        {!isHidden("worktrees") ? <FastWorktreeCheckoutRow /> : null}
        {isElectron && !isMacPlatform(navigator.platform) ? <KeepRunningInTrayRow /> : null}
        {/* bottega: Delete old tool calls stays hidden until Bottega decides on the feature. */}
        {!isHidden("step-retention-labs") ? <DeleteOldToolCallsRow /> : null}
        {/* bottega: The mode has no entry until the reports have a Bottega collector. */}
        {!isHidden("agent-feedback-labs") ? <AgentFeedbackRow /> : null}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function ThreadGroupsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("thread-groups")}
      settingKeys={["threadGroupsEnabled"]}
      description={gt`In the sidebar, choose Add to group… or Move to group… (under Organize if shown). Forks and agent-started threads join automatically. Subagents stay separate.`}
      control={
        <ScopedSwitch
          settingKeys={["threadGroupsEnabled"]}
          checked={settings.threadGroupsEnabled}
          onCheckedChange={(checked) => updateSettings({ threadGroupsEnabled: Boolean(checked) })}
          aria-label={gt`Thread groups`}
        />
      }
    />
  );
}

function ThreadGroupTintRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-group-tint")}
      devicePreference
      description={gt`Tint a thread group and its threads with the group's icon color.`}
      control={
        <Switch
          checked={settings.sidebarThreadGroupTint}
          onCheckedChange={(checked) =>
            updateSettings({ sidebarThreadGroupTint: Boolean(checked) })
          }
          aria-label={gt`Group color background`}
        />
      }
    />
  );
}
function BroadcastModeRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("broadcast-mode")}
      devicePreference
      description={gt`Hide detected emails, IP addresses and API keys on screen. Some details may still be visible. Sent and copied text stays unchanged.`}
      control={
        <Switch
          checked={settings.broadcastMode}
          onCheckedChange={(broadcastMode) => updateSettings({ broadcastMode })}
          aria-label={searchableSetting("broadcast-mode").title}
        />
      }
    />
  );
}

function KeepRunningInTrayRow() {
  const searchableSetting = useSearchableSetting();
  const { mode, setMode, requesting, permissionMessage } = useNotificationMode();
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("keep-running-in-tray")}
      devicePreference
      description={
        navigator.platform.toLowerCase().includes("linux")
          ? gt`Closing the window keeps Bottega running in the system tray, so agents and remote connections keep working. Open or quit it from the tray icon. If your desktop has no system tray, closing the window quits Bottega.`
          : gt`Closing the window keeps Bottega running in the system tray, so agents and remote connections keep working. Open or quit it from the tray icon.`
      }
      status={permissionMessage}
      control={
        <>
          {settings.keepRunningInTray && !hasDesktopNotifications(mode) ? (
            <Button
              size="xs"
              variant="secondary"
              disabled={requesting}
              onClick={() =>
                void setMode(
                  hasNotificationSound(mode) ? "notifications-and-sound" : "notifications",
                )
              }
            >
              <T>Turn on notifications</T>
            </Button>
          ) : null}
          <Switch
            checked={settings.keepRunningInTray}
            onCheckedChange={(checked) => updateSettings({ keepRunningInTray: Boolean(checked) })}
            aria-label={gt`Keep running in tray`}
          />
        </>
      }
    />
  );
}

function ThreadPopoutWindowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-popout-windows")}
      devicePreference
      description={gt`Open a thread in its own window, from its title or right-click menu.`}
      control={
        <Switch
          checked={settings.threadPopoutWindowsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ threadPopoutWindowsEnabled: Boolean(checked) })
          }
          aria-label={gt`Thread pop-out windows`}
        />
      }
    />
  );
}

function FoldBackgroundUpdatesRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("fold-background-updates")}
      devicePreference
      description={gt`Fold short subagent and pull request updates once a newer reply replaces them. Expand the work duration to see them again.`}
      control={
        <Switch
          checked={settings.foldBackgroundUpdates}
          onCheckedChange={(checked) => updateSettings({ foldBackgroundUpdates: Boolean(checked) })}
          aria-label={gt`Fold background updates`}
        />
      }
    />
  );
}

/** Signed out of T3 Connect, the row offers to sign in instead of its switch. */
function GuestLinksRowWithSignIn() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { isSignedIn } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  // `isSignedIn` is undefined until Clerk loads.
  if (isSignedIn !== false) return <GuestLinksRow />;
  return (
    <SettingsRow
      {...searchableSetting("guest-links")}
      description={gt`Share a thread with a guest who watches it live in a browser and sends messages you approve. Sign in to Bottega Connect to use guest links.`}
      control={
        <Button size="sm" variant="outline" onClick={openAuthPrompt}>
          <T>Sign in</T>
        </Button>
      }
    />
  );
}

function GuestLinksRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const messages = useMessages();
  const scope = useOptionalSettingsScope();
  const primaryPolicy = usePrimaryManagedPolicy();
  // Guests arrive through T3 Connect, so a policy that turns Connect off turns this off too.
  const connectDenial = firstManagedDenial(
    scope
      ? scope.connectedEnvironments.map((environment) => environment.serverConfig?.managedPolicy)
      : [primaryPolicy],
    (policy) => managedCapabilityDenial(policy, "connect", messages),
  );
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("guest-links")}
      settingKeys={["guestSharingEnabled"]}
      // Turning guest links off still works without T3 Connect.
      managed={settings.guestSharingEnabled ? undefined : connectDenial}
      description={
        <T>
          Share a thread with a guest who watches live and sends messages you approve. Sign in and
          link this machine in{" "}
          <Link to="/settings/access" className="underline underline-offset-2">
            Sharing & access
          </Link>
          . Turning it off stops every guest link.
        </T>
      }
      control={
        <ScopedSwitch
          settingKeys={["guestSharingEnabled"]}
          checked={settings.guestSharingEnabled}
          onCheckedChange={(checked) => updateSettings({ guestSharingEnabled: Boolean(checked) })}
          aria-label={gt`Guest links`}
        />
      }
    />
  );
}

function WorkflowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflows-beta")}
      settingKeys={["workflowsEnabled"]}
      description={gt`Run multi-step workflows from files in the workflows folder of this server's Bottega home. Open them from the command palette. While off, nothing in that folder runs; runs wait until it is on again.`}
      control={
        <ScopedSwitch
          settingKeys={["workflowsEnabled"]}
          checked={settings.workflowsEnabled}
          onCheckedChange={(checked) => updateSettings({ workflowsEnabled: Boolean(checked) })}
          aria-label={gt`Workflows`}
        />
      }
    />
  );
}

const NO_GROUPING: Intl.NumberFormatOptions = { useGrouping: false };

function WorkflowSkippedRunsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["workflowSkippedRunsKept"]);
  const gt = useGT();
  if (!settings.workflowsEnabled) return null;
  const kept = settings.workflowSkippedRunsKept;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflow-skipped-runs")}
      settingKeys={["workflowSkippedRunsKept"]}
      description={gt`How many skipped runs each workflow keeps in its history. Older skipped runs are deleted; runs that did something are always kept.`}
      resetAction={
        mixed || kept !== DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT ? (
          <SettingResetButton
            ariaLabel={gt`Reset skipped runs kept to default`}
            onClick={() =>
              updateSettings({ workflowSkippedRunsKept: DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT })
            }
          />
        ) : null
      }
      control={
        <div className="w-24">
          <NumberField
            value={mixed ? null : kept}
            min={0}
            max={MAX_WORKFLOW_SKIPPED_RUNS_KEPT}
            format={NO_GROUPING}
            size="sm"
            onValueCommitted={(value) => {
              if (value === null || !Number.isInteger(value) || (!mixed && value === kept)) return;
              updateSettings({ workflowSkippedRunsKept: value });
            }}
          >
            <NumberFieldGroup>
              <NumberFieldInput
                aria-label={gt`Skipped runs kept`}
                placeholder={mixed ? gt`Mixed` : undefined}
                onKeyDown={commitNumberFieldOnEnter}
              />
            </NumberFieldGroup>
          </NumberField>
        </div>
      }
    />
  );
}

function BackgroundCompactionRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const m = useMessages();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("background-compaction-beta")}
      settingKeys={["backgroundCompactionEnabled"]}
      description={m(backgroundCompactionDescription)}
      control={
        <ScopedSwitch
          settingKeys={["backgroundCompactionEnabled"]}
          checked={settings.backgroundCompactionEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ backgroundCompactionEnabled: Boolean(checked) })
          }
          aria-label={gt`Background compaction`}
        />
      }
    />
  );
}

/** Shows only when every machine in scope honors it; older Windows and Linux servers do not. */
function FastWorktreeCheckoutRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.fastWorktreeCheckout !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("worktree-fast-checkout")}
      settingKeys={["fastWorktreeCheckout"]}
      description={gt`On Windows and Linux, prepares a new thread’s worktree while you type. If you don’t send, it’s deleted after five minutes. On a Mac, clones new worktrees from a cached checkout, which is deleted when you turn this off.`}
      control={
        <ScopedSwitch
          settingKeys={["fastWorktreeCheckout"]}
          checked={settings.fastWorktreeCheckout}
          onCheckedChange={(checked) => updateSettings({ fastWorktreeCheckout: Boolean(checked) })}
          aria-label={gt`Fast worktree checkout`}
        />
      }
    />
  );
}

function DeleteOldToolCallsRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.deleteOldToolCalls !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("delete-old-tool-calls")}
      settingKeys={["deleteOldToolCalls"]}
      description={gt`Permanently delete tool calls and reasoning after a subagent is idle for 2 days or another thread for 30 days, and long tool input and output from before a compaction after 2 days. Messages and answers stay. Runs only when the database is over 1 GiB.`}
      control={
        <ScopedSwitch
          settingKeys={["deleteOldToolCalls"]}
          checked={settings.deleteOldToolCalls}
          onCheckedChange={(checked) => updateSettings({ deleteOldToolCalls: Boolean(checked) })}
          aria-label={gt`Delete old tool calls`}
        />
      }
    />
  );
}

/** Shows only when every machine in scope honors it; older servers drop the setting. */
const AGENT_FEEDBACK_MODES = AgentFeedbackMode.literals;
const AGENT_FEEDBACK_MODE_LABELS: Record<AgentFeedbackMode, string> = {
  off: msg("Off"),
  "on-request": msg("When I ask"),
};
const AGENT_FEEDBACK_MODE_DESCRIPTIONS: Record<AgentFeedbackMode, string> = {
  off: msg("Agents send no feedback to the Bottega team."),
  "on-request": msg(
    "When you ask, agents show you a short report about Bottega and send it to the Bottega team if you approve.",
  ),
};

function AgentFeedbackRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const m = useMessages();
  const mixed = useScopedSettingsMixed(["agentFeedback"]);
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) => environment.serverConfig?.environment.capabilities.agentFeedback !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("agent-feedback")}
      settingKeys={["agentFeedback"]}
      description={
        mixed
          ? gt`The selected machines use different agent feedback modes.`
          : m(AGENT_FEEDBACK_MODE_DESCRIPTIONS[settings.agentFeedback.mode])
      }
      control={
        <Select
          value={mixed ? null : settings.agentFeedback.mode}
          onValueChange={(mode) => {
            if (mode !== null) updateSettings({ agentFeedback: { mode } });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt`Agent feedback`}>
            <SelectValue>
              {(mode: AgentFeedbackMode | null) =>
                mode === null ? gt`Mixed` : m(AGENT_FEEDBACK_MODE_LABELS[mode])
              }
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {AGENT_FEEDBACK_MODES.map((mode) => (
              <SelectItem key={mode} hideIndicator value={mode}>
                {m(AGENT_FEEDBACK_MODE_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
