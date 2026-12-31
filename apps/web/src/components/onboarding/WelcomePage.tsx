// bottega: Apply the product feature policy at this entry point.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth } from "@clerk/react";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig, ServerProvider } from "@t3tools/contracts/server";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AgentSessionSource } from "@t3tools/contracts/agentSessions";
import {
  AuthProvidersManageScope,
  AuthRelayReadScope,
  AuthRelayWriteScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import { ProviderDriverKind, withProviderUsageAccess } from "@t3tools/contracts/providerInstance";
import { Link, useBlocker } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  SmartphoneIcon,
  TerminalIcon,
} from "lucide-react";
import { T, useGT, useMessages, Var, part, plural } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

// bottega: Setup is a two-step scene with a product preview.
import { OnboardingPreview } from "../../bottega/onboarding/OnboardingPreview";
// bottega: Bring-your-projects ask screen with local privacy in the lead and an optional Switch card.
import { OnboardingProjectsAsk } from "../../bottega/onboarding/OnboardingProjectsAsk";
import { OnboardingScene } from "../../bottega/onboarding/OnboardingScene";
// bottega: Unified flat install and sign-in dialog for CLI and managed agents.
import { GuidedAgentSetup } from "../../bottega/onboarding/GuidedAgentSetup";
import {
  type OnboardingStep,
  resolveOnboardingStep,
  resolveOnboardingSteps,
  shouldDiscoverInstalledProviders,
} from "../../bottega/onboarding/onboardingSteps.logic";
// bottega: An agent row's one action opens one dialog for its install, sign-in, update or fix.
import { AgentActionButton } from "../../bottega/onboarding/AgentActionButton";
import {
  type AgentAction,
  isTerminalDriver,
  resolveAgentAction,
} from "../../bottega/onboarding/agentAction.logic";
import {
  AgentSetupDialog,
  type AgentSetupTerminal,
} from "../../bottega/onboarding/AgentSetupDialog";
// bottega: The last page, shown only when something did not finish.
import {
  EMPTY_IMPORT_REPORT,
  OnboardingReadyBody,
  type OnboardingOutcome,
} from "../../bottega/onboarding/OnboardingReady";
import { MOBILE_APP_URL } from "../../branding";
import { useLocalStorage } from "../../hooks/useLocalStorage";
// bottega: Gate installed CLI discovery on hydrated first-run onboarding state.
import {
  useClientSettings,
  useClientSettingsHydrationStatus,
  usePersistEnvironmentProviderInstanceMutation,
} from "../../hooks/useSettings";
import { useCloudLinkState } from "../../cloud/cloudLinkState";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { retryClerkLoad, useClerkLoadFailed } from "../clerk/clerkLoadFailure";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { completeOnboarding } from "../../onboarding/firstRun";
// bottega: Finish setup by opening a first App project.
import { FirstAppButton } from "../../bottega/home/FirstAppButton";
// bottega: Settings and first run share project selection and import.
import {
  ProjectImportList,
  useImportSourcesLabel,
} from "../../bottega/projectImport/ProjectImportList";
import { useProjectImport, type ImportReport } from "../../bottega/projectImport/useProjectImport";
import {
  resolveOnboardingProviderInstallCommand,
  resolveOnboardingProviderLoginCommand,
} from "../../onboarding/providerReadiness.logic";
import {
  cliTerminalStep,
  isBrokenCli,
  groupWelcomeAgents,
  isBrokenVersion,
  welcomeAgentNeedsSetup,
  // bottega: Clarify which Antigravity install the setup page uses.
  welcomeAgentName as agentName,
  welcomeAgentState,
  welcomeOffersPhone,
} from "../../onboarding/welcomePage.logic";
import {
  StoredWelcomeImportSelection,
  type WelcomeImportSelection,
  welcomeImportSelectionKey,
} from "../../onboarding/welcomeState";
import { waitForProject } from "../../state/entities";
import {
  useEnvironment,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { useEnvironmentStateHeldFor } from "../../hooks/useEnvironmentDisconnectDelay";
import { useManagedPolicy } from "../../state/managedPolicy";
import { useProjectScans } from "../../onboarding/useProjectScans";
import { environmentProvidersIgnoringCheckedAtAtom, serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  managedInstanceLocks,
  readCodexSetupMode,
  withProviderEnabled,
} from "@t3tools/client-runtime/provider-instance-settings";
import { getProviderSummary } from "@t3tools/client-runtime/provider-status";
import { AddProviderInstanceDialog } from "../settings/AddProviderInstanceDialog";
import { useDesktopCliCommand } from "../settings/CliCommandSettingsRow";
import { CodexSetupSection } from "../settings/CodexSetupSection";
import { isManagedCodexProvider } from "../settings/CodexSetupSection.logic";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ACPRegistryIcon } from "../Icons";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { QRCodeSvg } from "../ui/qr-code";
import { ScrollArea } from "../ui/scroll-area";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { cn } from "../../lib/utils";

/**
 * First-run page for one computer: its agents, the projects found in agent history, and the
 * phone app. Every part is optional except one ready agent to start chatting.
 */
export function WelcomePage({
  environmentId,
  onDone,
  onCancel,
  reviewProjects = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly onDone: (projectRef?: ScopedProjectRef, firstApp?: boolean) => void | Promise<void>;
  // Leaves without importing or finishing setup, such as back to Settings.
  readonly onCancel?: (() => void) | undefined;
  readonly reviewProjects?: boolean;
}) {
  const environments = useEnvironmentIdentities();
  const gt = useGT();
  const label =
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    gt`this computer`;
  const welcomeAgents = useWelcomeAgents(environmentId);
  const agentReady = welcomeAgents.readyCount > 0;
  // The phone and `t3` on PATH belong to the primary computer, so only it offers them.
  const isPrimary = usePrimaryEnvironmentId() === environmentId;
  // The same access Settings → Sharing & access checks.
  const canReadRelay = useEnvironmentScope(environmentId, AuthRelayReadScope);
  const canWriteRelay = useEnvironmentScope(environmentId, AuthRelayWriteScope);
  const managedPolicy = useManagedPolicy(environmentId);
  // bottega: The phone is set up from Settings, not during setup.
  const showPhone =
    !isHidden("onboarding-phone") &&
    welcomeOffersPhone({
      isPrimary,
      cloud: hasCloudPublicConfig(),
      canShare: canReadRelay && canWriteRelay,
      policy: managedPolicy,
    });
  const [storedSelection, storeSelection] = useLocalStorage(
    welcomeImportSelectionKey(environmentId),
    null,
    StoredWelcomeImportSelection,
  );
  // Agent history is read only after the user asks: a saved selection or an explicit project review link.
  const [scanRequested, setScanRequested] = useState(
    () => storedSelection !== null || reviewProjects,
  );
  const projectFind = useProjectHistoryFind(environmentId);
  const scans = useProjectScans(
    scanRequested && !isHidden("history-import") ? [environmentId] : [],
  );
  // The page keeps its own copy, so a failed write (a full quota) cannot undo a choice.
  const [importSelection, setImportSelectionState] = useState(storedSelection);
  const setImportSelection = (next: WelcomeImportSelection | null) => {
    setImportSelectionState(next);
    storeSelection(next);
  };
  // True from Start until the landing; leaving earlier would drop the import or the landing.
  const holdPageRef = useRef(false);
  useBlocker({
    shouldBlockFn: () => {
      if (!holdPageRef.current) return false;
      toastManager.add({
        id: "welcome-finishing",
        type: "info",
        title: gt`Finishing setup`,
        description: gt`One moment.`,
      });
      return true;
    },
    // Electron cancels a quit silently when unload is blocked. A later visit resumes the import.
    enableBeforeUnload: false,
  });
  const finishingPromiseRef = useRef<Promise<boolean> | null>(null);
  // Starting before the project list loads keeps saved picks, such as an import a quit cut short.
  const keepChoicesRef = useRef(false);
  // bottega: Setup opens Bottega directly. The Ready page shows only when an import or the final
  // save had a problem, so nothing about it needs a toast.
  const [outcome, setOutcome] = useState<OnboardingOutcome | null>(null);
  const [finishing, setFinishing] = useState(false);
  const finish = (report: ImportReport = EMPTY_IMPORT_REPORT, firstApp = false) => {
    if (finishingPromiseRef.current !== null) return finishingPromiseRef.current;
    holdPageRef.current = true;
    setFinishing(true);
    const completion = completeOnboarding()
      .then(async () => {
        // Release before onDone so its own navigation is not blocked.
        holdPageRef.current = false;
        // bottega: Start the first App with the Create App skill selected.
        await onDone(report.projectRef, firstApp);
        if (!keepChoicesRef.current) setImportSelection(null);
        return true;
      })
      .catch(() => {
        holdPageRef.current = false;
        setOutcome({ ...report, saveFailed: true });
        return false;
      })
      .finally(() => {
        setFinishing(false);
        if (finishingPromiseRef.current === completion) {
          finishingPromiseRef.current = null;
        }
      });
    finishingPromiseRef.current = completion;
    return completion;
  };
  const projectImport = useProjectImport({
    scans,
    importSelection,
    onImportSelectionChange: setImportSelection,
    // bottega: Only first run needs the selected project to reach the client before opening it.
    busyRef: holdPageRef,
    waitForLanding: waitForProject,
    onDone: async (report) => {
      if (report.problems.length > 0) {
        setOutcome({ ...report, saveFailed: false });
      } else {
        await finish(report);
      }
    },
  });
  const { isImporting } = projectImport;
  // Without import permission, starting simply skips the projects.
  const selected = projectImport.canWrite ? projectImport.selected : [];
  const newCount = selected.filter(projectImport.isNew).length;
  const start = () => {
    if (isHidden("history-import")) {
      void finish();
      return;
    }
    keepChoicesRef.current = scans.some((scan) => scan.data === null);
    if (selected.length === 0) {
      void projectImport.finishAfterImport();
      return;
    }
    void projectImport.importSelected();
  };
  const cancelable = onCancel !== undefined;
  const cancel = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (isImporting || holdPageRef.current) return;
    onCancel?.();
  });
  // On window so popups and the sign-in terminal, which handle Escape on document, go first.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for Escape anywhere on the page, including with nothing focused
  useEffect(() => {
    if (!cancelable) return;
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [cancelable]);

  // bottega: Agents first, then projects while there is history to import.
  const [chosenStep, setChosenStep] = useState<OnboardingStep>(() =>
    reviewProjects ? "projects" : "agents",
  );
  const scan = scans[0];
  const importSources = useImportSourcesLabel(environmentId);
  const steps = resolveOnboardingSteps({
    importHidden: isHidden("history-import"),
    importSourceCount: importSources.count,
    scanPending: scan?.isPending === true,
    scanFailed: scan !== undefined && scan.error !== null,
    candidateCount: projectImport.candidates.length,
  });
  const step = resolveOnboardingStep(steps, chosenStep);
  const hasProjectsStep = steps.includes("projects");
  const importSourcesLabel = importSources.label;
  const startLabel = isImporting
    ? selected.length > 0
      ? gt`Importing…`
      : gt`Starting…`
    : newCount > 0
      ? gt`${plural({ count: newCount }, { one: part`Import ${{ count: newCount }} project and start`, other: part`Import ${{ count: newCount }} projects and start` })}`
      : selected.length > 0
        ? gt`Import threads and start`
        : gt`Start without importing`;
  const advance = hasProjectsStep ? () => setChosenStep("projects") : start;
  // bottega: The App path stays available on the last step after setting up an agent, unless the
  // product hides it.
  const firstApp =
    agentReady && !isHidden("onboarding-first-app") ? (
      <FirstAppButton
        environmentId={environmentId}
        blocked={isImporting}
        open={(ref) => finish({ ...EMPTY_IMPORT_REPORT, projectRef: ref }, true)}
      />
    ) : null;
  const previewProjects = [...selected]
    .sort((a, b) => (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? ""))
    .map((candidate) => ({
      key: candidate.key,
      name: candidate.title,
      lastActiveAt: candidate.lastActiveAt,
    }));
  const readyAgents = welcomeAgents.found.filter(
    (provider) => welcomeAgentState(provider, welcomeAgents.serverConfig?.settings) === "ready",
  );
  const previewAgents = readyAgents.map((provider) => ({
    key: provider.instanceId,
    driver: provider.driver,
    name: agentName(provider),
  }));
  const scanFailedEmpty =
    scanRequested &&
    scan !== undefined &&
    scan.error !== null &&
    projectImport.candidates.length === 0 &&
    !scan.isPending;
  const backButton =
    onCancel === undefined ? null : (
      <Button variant="ghost-muted" className="-ml-3" disabled={isImporting} onClick={onCancel}>
        <T context="verb, leaves without importing">Back</T>
      </Button>
    );
  const startWithoutImporting = (
    <Button variant="ghost-muted" className="-ml-3" disabled={isImporting} onClick={start}>
      <T>Start without importing</T>
    </Button>
  );

  const page =
    outcome !== null
      ? {
          title: outcome.saveFailed ? gt`Almost there` : gt`You're all set`,
          lead: outcome.saveFailed
            ? gt`Bottega could not save your setup. Nothing was lost. Try again.`
            : gt`Bottega is ready on ${{ computer: label }}.`,
          body: (
            <OnboardingReadyBody
              outcome={outcome}
              agents={readyAgents.map(agentName)}
              retrying={isImporting || finishing}
              onRetryImport={() => void projectImport.retryImport()}
            />
          ),
          actions: (
            <>
              <span className="flex-1" />
              <Button disabled={finishing || isImporting} onClick={() => void finish(outcome)}>
                {isImporting
                  ? gt`Importing…`
                  : outcome.saveFailed
                    ? gt`Try again`
                    : gt`Open Bottega`}
              </Button>
            </>
          ),
        }
      : step === "agents"
        ? {
            title: gt`Welcome to Bottega`,
            lead: (
              <T>
                Setting up{" "}
                <span className="text-foreground">
                  <Var>{label}</Var>
                </span>
                . Bottega runs the coding agents you already use. Set up one to start chatting.
              </T>
            ),
            body: (
              <>
                <AgentsSection
                  environmentId={environmentId}
                  label={label}
                  isPrimary={isPrimary}
                  onImportSourceEnabled={() => scans[0]?.refresh()}
                />
                {showPhone ? <PhoneSection environmentId={environmentId} /> : null}
              </>
            ),
            actions: (
              <>
                {backButton ??
                  (agentReady ? null : (
                    <Button
                      variant="ghost-muted"
                      className="-ml-3"
                      disabled={isImporting}
                      onClick={advance}
                    >
                      {hasProjectsStep ? (
                        gt`Continue without an agent`
                      ) : (
                        <T>Start without an agent</T>
                      )}
                    </Button>
                  ))}
                <span className="flex-1" />
                <Button
                  variant={firstApp ? "outline" : "default"}
                  disabled={!agentReady || isImporting}
                  onClick={advance}
                >
                  {hasProjectsStep ? gt`Continue` : startLabel}
                </Button>
                {hasProjectsStep ? null : firstApp}
              </>
            ),
          }
        : {
            title: gt`Bring your projects along`,
            // bottega: Keep the local-only privacy promise in the lead instead of a middle divider row.
            lead: scanRequested
              ? gt`Pick the projects to bring from your ${{ sources: importSourcesLabel }} history. Their threads come with them.`
              : gt`Find projects and threads in your ${{ sources: importSourcesLabel }} history. Read locally; nothing is sent anywhere.`,
            body: scanRequested ? (
              <div id={`projects:${environmentId}`} className="flex min-h-0 flex-1 flex-col">
                <ProjectImportList
                  environmentId={environmentId}
                  scan={scan}
                  projectImport={projectImport}
                />
              </div>
            ) : (
              // bottega: Present usage limits as an optional Settings-style Switch card.
              <OnboardingProjectsAsk
                usage={projectFind.importSourceCount === 0 ? null : projectFind}
                disabled={isImporting}
              />
            ),
            // bottega: No Back. Skipping the import is the quiet action on the left.
            actions: !scanRequested ? (
              <>
                {backButton ?? startWithoutImporting}
                <span className="flex-1" />
                <Button
                  className="whitespace-nowrap"
                  disabled={isImporting}
                  onClick={() => void projectFind.find(() => setScanRequested(true))}
                >
                  <T>Import my projects</T>
                </Button>
                {firstApp}
              </>
            ) : scanFailedEmpty ? (
              <>
                {backButton ?? startWithoutImporting}
                <span className="flex-1" />
                <Button disabled={isImporting} onClick={scan.refresh}>
                  {gt`Try again`}
                </Button>
              </>
            ) : (
              <>
                {backButton}
                <span className="flex-1" />
                <Button
                  variant={firstApp ? "outline" : "default"}
                  disabled={isImporting}
                  onClick={start}
                >
                  {startLabel}
                </Button>
                {firstApp}
              </>
            ),
          };

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt`Welcome`)}
      role="main"
      // bottega: Clip, so nothing can scroll the welcome page out of reach.
      className="h-dvh min-h-0 overflow-clip overscroll-y-none"
    >
      <OnboardingScene
        step={outcome !== null ? "ready" : step}
        preview={
          <OnboardingPreview
            step={outcome !== null ? "projects" : step}
            projects={previewProjects}
            agents={previewAgents}
            showUsageBadge={
              outcome === null &&
              step === "projects" &&
              !scanRequested &&
              projectFind.importSourceCount > 0 &&
              projectFind.includeUsage
            }
          />
        }
        title={page.title}
        lead={page.lead}
        body={page.body}
        actions={page.actions}
      />
    </SidebarInset>
  );
}

// Each part of the page is one band: its label on the left, its rows on the right.
function WelcomeSection({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="grid gap-x-10 border-b border-border/60 py-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
      <h2 className="text-sm leading-10 text-muted-foreground">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

// Rows share one icon column, so names, checkboxes, and steps line up down the page.
function RowIcon({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <span
      className={cn(
        "flex size-5 shrink-0 items-center justify-center text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

// bottega: Keep cwd and keybindings alongside upstream's welcome config slice for guided agent terminals.
type WelcomeServerConfig = Pick<
  ServerConfig,
  "cwd" | "environment" | "keybindings" | "managedPolicy" | "settings"
>;

const welcomeServerConfigAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): WelcomeServerConfig | null => {
    const config = get(serverEnvironment.configValueAtom(environmentId));
    if (config === null) return null;
    const previous = Option.getOrNull(get.self<WelcomeServerConfig | null>());
    if (
      previous !== null &&
      previous.cwd === config.cwd &&
      previous.environment === config.environment &&
      previous.keybindings === config.keybindings &&
      previous.managedPolicy === config.managedPolicy &&
      previous.settings === config.settings
    ) {
      return previous;
    }
    return {
      cwd: config.cwd,
      environment: config.environment,
      keybindings: config.keybindings,
      settings: config.settings,
      ...(config.managedPolicy !== undefined ? { managedPolicy: config.managedPolicy } : {}),
    };
  }).pipe(Atom.withLabel(`web-welcome-server-config:${environmentId}`)),
);

// Shared by the page (to enable Start) and the agents section, so both agree on what is ready.
function useWelcomeAgents(environmentId: EnvironmentId) {
  const providers = useAtomValue(environmentProvidersIgnoringCheckedAtAtom(environmentId));
  const serverConfig = useAtomValue(welcomeServerConfigAtom(environmentId));
  const managedPolicy = serverConfig?.managedPolicy;
  return {
    providers,
    serverConfig,
    ...groupWelcomeAgents(providers, serverConfig?.settings, agentName, (provider) =>
      isManagedDriverAllowed(managedPolicy, provider.driver),
    ),
  };
}

const isImportSource = Schema.is(AgentSessionSource);

const ACP_REGISTRY_DRIVER_KIND = ProviderDriverKind.make("acpRegistry");
// bottega: A check that runs this long stops holding the list; Check again starts it over.
const SLOW_CHECK_MS = 15_000;

// "Use existing CLI" for Codex installs the CLI, or signs in to one that is installed.
const cliAction = (provider: ServerProvider): AgentAction =>
  provider.installed && !isBrokenCli(provider)
    ? { label: "signIn", tone: "warn", opens: "terminal", command: "login" }
    : { label: "install", tone: "none", opens: "terminal", command: "install" };

function AgentsSection({
  environmentId,
  label,
  isPrimary,
  onImportSourceEnabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isPrimary: boolean;
  // The project scan only reads agents that are on, so turning one on can find more history.
  readonly onImportSourceEnabled: () => void;
}) {
  const { providers, serverConfig, checking, readyCount, found, available } =
    useWelcomeAgents(environmentId);
  const gt = useGT();
  const messages = useMessages();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  // bottega: Read hydrated onboarding completion state so reopening Welcome from Settings skips CLI auto-discovery.
  const settingsHydrated = useClientSettingsHydrationStatus() === "ready";
  const onboardingCompletedAt = useClientSettings((settings) => settings.onboardingCompletedAt);
  const canDiscoverInstalled = shouldDiscoverInstalledProviders({
    hydrated: settingsHydrated,
    onboardingCompletedAt,
    canManageProviders,
  });
  const connectionPhase = useEnvironment(environmentId)?.connection.phase;
  // bottega: While the connection is down the list stays, dimmed, so no choice is lost.
  const offline =
    connectionPhase === "reconnecting" ||
    connectionPhase === "offline" ||
    connectionPhase === "error";
  const slowCheck = useEnvironmentStateHeldFor(checking ? environmentId : null, SLOW_CHECK_MS);
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  const [addingProvider, setAddingProvider] = useState(false);
  // bottega: One dialog for an agent's install, sign-in, update, fix or setup.
  const [dialog, setDialog] = useState<{
    readonly provider: ServerProvider;
    readonly action: AgentAction;
    readonly autoStart?: boolean;
  } | null>(null);
  const [cliTerminalFor, setCliTerminalFor] = useState<ProviderInstanceId | null>(null);
  const codexLocks = managedInstanceLocks(
    useManagedPolicy(environmentId),
    ProviderDriverKind.make("codex"),
    messages,
  );
  const codexSetupModeLocked = Boolean(codexLocks?.configKeys.has("setupMode"));
  // The status line's latest news: an agent the dialog just set up, or a change that failed.
  const [notice, setNotice] = useState<{
    readonly tone: "ok" | "err";
    readonly text: string;
  } | null>(null);
  // bottega: First-run onboarding refreshes auto-detect locally installed CLI providers only when hydrated and permitted.
  const check = (instanceId?: ProviderInstanceId) =>
    refreshProviders({
      environmentId,
      input:
        instanceId === undefined
          ? canDiscoverInstalled
            ? { discoverInstalled: true }
            : {}
          : { instanceId },
    });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment to refresh its provider list when the environment changes
  useEffect(() => {
    void refreshProviders({
      environmentId,
      input: canDiscoverInstalled ? { discoverInstalled: true } : {},
    });
  }, [canDiscoverInstalled, environmentId, refreshProviders]);

  // Opened once the finished checks find nothing, since adding an agent is then the task. A first
  // status can be wrong, so this waits for the checks, and a later check never closes it.
  if (moreOpen === null && !checking && found.length === 0) setMoreOpen(true);
  const showMore = moreOpen ?? false;
  const acpAllowed =
    !isHidden("onboarding-acp-registry") &&
    isManagedDriverAllowed(serverConfig?.managedPolicy, ACP_REGISTRY_DRIVER_KIND);
  const stateOf = (provider: ServerProvider) => welcomeAgentState(provider, serverConfig?.settings);
  const live = (provider: ServerProvider) =>
    providers?.find((candidate) => candidate.instanceId === provider.instanceId) ?? provider;

  // bottega: Success closes the dialog; the row's Ready and the status line say it worked.
  const dialogProvider = dialog === null ? null : live(dialog.provider);
  if (dialog !== null && dialogProvider !== null && stateOf(dialogProvider) === "ready") {
    setDialog(null);
    setNotice({ tone: "ok", text: gt`${{ agent: agentName(dialogProvider) }} is ready.` });
  }

  // "Use existing CLI" opens guided setup (or terminal fallback) once Codex has checked the CLI.
  const cliProvider =
    cliTerminalFor === null
      ? undefined
      : providers?.find((provider) => provider.instanceId === cliTerminalFor);
  const cliStep =
    cliProvider === undefined ? "done" : cliTerminalStep(cliProvider, serverConfig?.settings);
  if (cliProvider !== undefined && cliStep !== "wait") {
    setCliTerminalFor(null);
    if (cliStep === "open") {
      const nextAction =
        resolveAgentAction(cliProvider, serverConfig?.settings) ?? cliAction(cliProvider);
      if (
        (nextAction.opens !== "terminal" || canOperateTerminal) &&
        (nextAction.opens !== "guided" || canManageProviders)
      ) {
        setDialog({ provider: cliProvider, action: nextAction });
      }
    }
  }

  const turnOn = async (provider: ServerProvider, clearNotice = true) => {
    if (serverConfig === null) return;
    if (clearNotice) setNotice(null);
    const instance = serverConfig.settings.providerInstances[provider.instanceId] ?? {
      driver: provider.driver,
    };
    const result = await persistProviderInstance({
      operation: "upsert",
      instanceId: provider.instanceId,
      instance: withProviderEnabled(instance, true),
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        const title = gt`Could not turn on ${{ agent: agentName(provider) }}.`;
        setNotice({
          tone: "err",
          text: cause instanceof Error ? `${title} ${cause.message}` : title,
        });
      }
      return;
    }
    void check(provider.instanceId);
    if (isImportSource(provider.driver)) onImportSourceEnabled();
  };

  // bottega: Wait for setupMode: "managed" to persist before switching to CodexSetupSection; surface save failures in the current dialog.
  const switchToManagedCodex = async (provider: ServerProvider): Promise<string | null> => {
    if (serverConfig === null || !canManageProviders || codexSetupModeLocked) return null;
    const instance = serverConfig.settings.providerInstances[provider.instanceId] ?? {
      driver: provider.driver,
      config: {},
    };
    const config =
      instance.config !== null && typeof instance.config === "object" ? instance.config : {};
    const result = await persistProviderInstance({
      operation: "upsert",
      instanceId: provider.instanceId,
      instance: {
        ...instance,
        enabled: true,
        config: { ...config, enabled: true, setupMode: "managed" },
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        const title = gt`Could not save Codex setup.`;
        return cause instanceof Error ? `${title} ${cause.message}` : title;
      }
      return null;
    }
    setDialog((current) =>
      current !== null &&
      current.provider.instanceId === provider.instanceId &&
      current.action.opens === "guided"
        ? {
            provider,
            action: { label: "setUp", tone: "none", opens: "setup" },
            autoStart: true,
          }
        : current,
    );
    return null;
  };

  // The full reason from the agent's check, for the row's hover card and the dialog.
  const reasonOf = (provider: ServerProvider) => {
    const state = stateOf(provider);
    if (state === "disabled" || state === "install") return null;
    if (isBrokenVersion(provider)) return provider.compatibilityAdvisory?.message ?? null;
    const headline = getProviderSummary(provider, messages).headline;
    // The agent's own message often names its login command, which the dialog lets the user copy.
    return state === "attention"
      ? (provider.unavailableReason ?? provider.message ?? headline)
      : (provider.message ?? headline);
  };

  const actionFor = (provider: ServerProvider) => {
    const state = stateOf(provider);
    if (state === "ready") return <ReadyMark />;
    if (state === "checking") {
      return slowCheck ? (
        <Button
          size="xs"
          variant="ghost-muted"
          className="-mr-2"
          disabled={offline}
          onClick={() => void check(provider.instanceId)}
        >
          {gt`Check again`}
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">
          <T>Checking…</T>
        </span>
      );
    }
    const action = resolveAgentAction(provider, serverConfig?.settings);
    if (action === null) return null;
    return (
      <AgentActionButton
        agent={agentName(provider)}
        action={action}
        reason={reasonOf(provider)}
        disabled={
          offline ||
          serverConfig === null ||
          (action.opens === "turnOn" && !canManageProviders) ||
          (action.opens === "guided" && !canManageProviders) ||
          (action.opens === "setup" && provider.driver === "antigravity" && !canManageProviders) ||
          (action.opens === "terminal" && !canOperateTerminal)
        }
        onClick={() => {
          if (action.opens === "turnOn") {
            void turnOn(provider);
            return;
          }
          setNotice(null);
          setDialog({ provider, action });
        }}
      />
    );
  };

  const notes = [
    !canOperateTerminal &&
    [...found, ...available].some(
      (provider) => resolveAgentAction(provider, serverConfig?.settings)?.opens === "terminal",
    )
      ? gt`This connection cannot control terminals.`
      : null,
    !canManageProviders &&
    (acpAllowed ||
      [...found, ...available].some(
        (provider) =>
          stateOf(provider) === "disabled" ||
          welcomeAgentNeedsSetup(provider, serverConfig?.settings) ||
          resolveAgentAction(provider, serverConfig?.settings)?.opens === "guided",
      ))
      ? gt`This connection cannot manage agents.`
      : null,
  ].filter((note) => note !== null);

  // bottega: One status line, then a list that fills the page and scrolls inside, so nothing
  // below it moves when the checks finish or the list grows.
  const shownAvailable = showMore ? available : available.slice(0, AVAILABLE_PREVIEW_COUNT);
  const hiddenCount = available.length - shownAvailable.length;
  const stillChecking = checking && found.length === 0 && !slowCheck;
  // A re-check keeps the list the user is working in; placeholders only stand in for an empty one.
  const nothingToList = stillChecking && available.length === 0;
  const rows: ReactNode[] = [];
  const pushRow = (provider: ServerProvider, compact: boolean) => {
    rows.push(
      <AgentRow
        key={provider.instanceId}
        provider={provider}
        compact={compact}
        action={actionFor(provider)}
      />,
    );
  };
  if (found.length > 0) {
    rows.push(<AgentGroupLabel key="label:found">{gt`On this computer`}</AgentGroupLabel>);
    for (const provider of found) pushRow(provider, false);
  }
  for (const note of notes) {
    rows.push(
      <p key={`note:${note}`} className="pl-8 text-xs text-muted-foreground">
        {note}
      </p>,
    );
  }
  if (available.length > 0 || acpAllowed) {
    rows.push(
      <AgentGroupLabel key="label:available">
        {found.length > 0 ? gt`You can add` : gt`Set up an agent`}
      </AgentGroupLabel>,
    );
  }
  for (const provider of shownAvailable) pushRow(provider, true);

  const checkAgain = (
    <Button
      variant="ghost-muted"
      size="xs"
      className="-mr-2"
      disabled={offline}
      onClick={() => {
        setNotice(null);
        void check();
      }}
    >
      {gt`Check again`}
    </Button>
  );
  const dialogAction =
    dialog === null || dialogProvider === null
      ? null
      : // A setup card that a re-check briefly calls "checking" keeps its dialog.
        dialog.action;
  return (
    <>
      <div
        role="status"
        className="mx-2.5 flex min-h-7 shrink-0 items-center justify-between gap-3 border-b border-border pb-2 text-xs text-muted-foreground tabular-nums"
      >
        {offline ? (
          <>
            <span className="flex items-center gap-1.5 text-foreground">
              <Spinner className="size-3" />
              <T>Reconnecting to this computer…</T>
            </span>
            <span>
              <T>Nothing you chose is lost</T>
            </span>
          </>
        ) : stillChecking ? (
          <span className="flex items-center gap-1.5">
            <Spinner className="size-3" />
            <T>
              Checking <Var>{label}</Var>…
            </T>
          </span>
        ) : (
          <>
            {notice !== null ? (
              <span
                className={cn(
                  "flex min-w-0 items-center gap-1.5",
                  notice.tone === "ok" ? "text-success-foreground" : "text-destructive-foreground",
                )}
              >
                {notice.tone === "ok" ? (
                  <CheckIcon aria-hidden className="size-3.5 shrink-0" />
                ) : (
                  <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
                )}
                <span className="truncate">{notice.text}</span>
              </span>
            ) : (
              <span>
                {providers == null
                  ? gt`Checking is taking longer than usual.`
                  : readyCount === 0
                    ? gt`Set up one agent to start.`
                    : gt`${{ ready: readyCount }} ready, ${{ more: available.length }} more you can add`}
              </span>
            )}
            {checkAgain}
          </>
        )}
      </div>
      <div
        inert={offline}
        aria-disabled={offline || undefined}
        className={cn("flex min-h-30 flex-1 flex-col", offline && "opacity-50")}
      >
        {/* bottega: Let scrolling reach the page actions once the list reaches its edge. */}
        <ScrollArea scrollFade chainVerticalScroll className="min-h-0 flex-1">
          <div className="px-2.5 pb-2">
            {nothingToList ? (
              <div aria-hidden className="flex flex-col gap-3 pt-4">
                {[64, 52, 44, 56, 40].map((width) => (
                  <div key={width} className="flex h-7 items-center gap-3">
                    <Skeleton className="size-4 shrink-0" />
                    <Skeleton className="h-2.5" style={{ width: `${width}%` }} />
                  </div>
                ))}
              </div>
            ) : (
              <>
                {rows}
                {available.length > AVAILABLE_PREVIEW_COUNT ? (
                  // bottega: The chevron takes the icon column, so the label lines up with the names.
                  <button
                    type="button"
                    aria-expanded={showMore}
                    onClick={() => setMoreOpen(!showMore)}
                    className="flex min-h-8 w-full cursor-pointer items-center gap-3 rounded-md text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <RowIcon>
                      <ChevronDownIcon
                        className={cn(
                          "size-3.5 motion-safe:transition-transform",
                          showMore && "rotate-180",
                        )}
                      />
                    </RowIcon>
                    {showMore ? gt`Show fewer` : gt`Show ${{ count: hiddenCount }} more`}
                  </button>
                ) : null}
                {acpAllowed && hiddenCount === 0 ? (
                  <div className="flex min-h-9 items-center gap-3">
                    <RowIcon>
                      <ACPRegistryIcon className="size-4" />
                    </RowIcon>
                    <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                      <T>More agents in the ACP Registry</T>
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!canManageProviders}
                      onClick={() => setAddingProvider(true)}
                    >
                      <T>Browse</T>
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </ScrollArea>
      </div>
      {/* bottega: `bottega` on PATH is set up from Settings, not during setup. */}
      {isPrimary && !isHidden("onboarding-cli-path") ? <CliPathSetup /> : null}
      {dialog !== null && dialogProvider !== null && dialogAction !== null ? (
        <AgentSetupDialog
          key={`${dialogProvider.instanceId}:${dialogAction.opens}`}
          driver={dialogProvider.driver}
          agent={agentName(dialogProvider)}
          action={dialogAction}
          reason={reasonOf(dialogProvider)}
          setupPanel={
            serverConfig === null ? null : dialogAction.opens === "guided" ? (
              <GuidedAgentSetup
                surface="dialog"
                environmentId={environmentId}
                environmentLabel={label}
                agent={agentName(dialogProvider)}
                provider={dialogProvider}
                platformOs={serverConfig.environment.platform.os}
                readOnly={!canManageProviders}
                terminal={
                  canOperateTerminal && isTerminalDriver(dialogProvider.driver)
                    ? agentTerminal(
                        environmentId,
                        dialogProvider,
                        { label: "signIn", tone: "warn", opens: "terminal", command: "login" },
                        serverConfig,
                      )
                    : undefined
                }
                // bottega: Hide built-in managed Codex switching when codex-chatgpt-managed is hidden.
                onSwitchToManagedCodex={
                  dialogProvider.driver === "codex" &&
                  canManageProviders &&
                  !codexSetupModeLocked &&
                  !isHidden("codex-chatgpt-managed")
                    ? () => switchToManagedCodex(dialogProvider)
                    : undefined
                }
                onCheckAgain={() => check(dialogProvider.instanceId)}
                onEnable={() => void turnOn(dialogProvider)}
              />
            ) : (
              <OnboardingCodexSetup
                environmentId={environmentId}
                provider={dialogProvider}
                serverConfig={serverConfig}
                autoStart={dialog.autoStart}
                onAutoStartConsumed={() =>
                  setDialog((current) => (current ? { ...current, autoStart: false } : null))
                }
                onUseCliChange={(useCli) =>
                  setCliTerminalFor(useCli ? dialogProvider.instanceId : null)
                }
              />
            )
          }
          terminal={
            serverConfig === null || dialogAction.opens !== "terminal"
              ? undefined
              : agentTerminal(environmentId, dialogProvider, dialogAction, serverConfig)
          }
          onCheckAgain={() => check(dialogProvider.instanceId)}
          onClose={() => {
            setDialog(null);
            setCliTerminalFor(null);
            void check();
          }}
        />
      ) : null}
      {addingProvider ? (
        <AddProviderInstanceDialog
          open
          environmentId={environmentId}
          environmentLabel={label}
          showMoreProviders
          onOpenChange={setAddingProvider}
          onCreated={(_instanceId, driver) => {
            void check();
            // A new Claude Code, Codex, or Pi instance can bring more history to import.
            if (isImportSource(driver)) onImportSourceEnabled();
          }}
        />
      ) : null}
    </>
  );
}

// The terminal an install, sign-in, update or fix runs in, for agents Bottega can install.
function agentTerminal(
  environmentId: EnvironmentId,
  provider: ServerProvider,
  action: AgentAction,
  serverConfig: WelcomeServerConfig,
): AgentSetupTerminal | undefined {
  if (!isTerminalDriver(provider.driver)) return undefined;
  const os = serverConfig.environment.platform.os;
  return {
    environmentId,
    providerInstanceId: provider.instanceId,
    cwd: serverConfig.cwd,
    command:
      action.command === "login"
        ? resolveOnboardingProviderLoginCommand(provider, serverConfig.settings, os)
        : resolveOnboardingProviderInstallCommand(provider.driver, os),
    keybindings: serverConfig.keybindings,
  };
}

function ReadyMark() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground">
      <CheckIcon className="size-3.5" />
      <T context="agent status">Ready</T>
    </span>
  );
}

// Agents to add beyond these sit behind "Show more", so the first view fits without scrolling.
const AVAILABLE_PREVIEW_COUNT = 3;

function AgentGroupLabel({ children }: { readonly children: ReactNode }) {
  return <p className="pt-3.5 pb-1 text-xs text-muted-foreground">{children}</p>;
}

/** Asks before reading agent history: one click finds projects and can also allow usage stats. */
// bottega: The choice to import is one click in the footer, so the scan consent and the usage
// access write stay in one place.
function useProjectHistoryFind(environmentId: EnvironmentId) {
  const gt = useGT();
  const { count: importSourceCount } = useImportSourcesLabel(environmentId);
  const { providers, serverConfig } = useWelcomeAgents(environmentId);
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const [includeUsage, setIncludeUsage] = useState(true);
  const usageCheckboxId = `welcome-usage-access-${environmentId}`;
  const find = async (onFound: () => void) => {
    onFound();
    if (!includeUsage || !serverConfig) return;
    const results = await Promise.all(
      (providers ?? []).flatMap((provider) => {
        if (!provider.enabled || !isImportSource(provider.driver)) return [];
        const instance = serverConfig.settings.providerInstances[provider.instanceId];
        if (instance?.usageAccess !== undefined) return [];
        return [
          persistProviderInstance({
            operation: "upsert",
            instanceId: provider.instanceId,
            instance: withProviderUsageAccess(instance, provider.driver, "allowed"),
          }),
        ];
      }),
    );
    // Discovery goes ahead either way; Usage asks again for any agent that did not save.
    if (results.some((result) => result._tag === "Failure" && !isAtomCommandInterrupted(result))) {
      toastManager.add({ type: "error", title: gt`Could not save usage access` });
    }
  };
  return { includeUsage, setIncludeUsage, usageCheckboxId, find, importSourceCount };
}

function PhoneSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <WelcomeSection title={gt`Phone`}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex min-h-10 items-center gap-3 py-1">
          <RowIcon>
            <SmartphoneIcon className="size-4" />
          </RowIcon>
          <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
            <T>Use Bottega on your phone</T>
          </span>
          <CollapsibleTrigger render={<Button variant="ghost-muted" size="xs" />}>
            {open ? gt`Hide` : gt`Set up`}
            <ChevronDownIcon className={cn("size-3.5", open && "rotate-180")} />
          </CollapsibleTrigger>
        </div>
        <CollapsiblePanel>
          <div className="flex items-center gap-8 pt-2 pb-3 pl-8">
            <ol className="min-w-0 flex-1 space-y-5">
              <PhoneStep step={1}>
                <p className="text-sm text-foreground">
                  <T>Scan with your phone to get the app.</T>
                </p>
              </PhoneStep>
              <PhoneStep step={2}>
                <PhoneConnectLink environmentId={environmentId} />
              </PhoneStep>
            </ol>
            {/* One code for both stores: the link opens the store that matches the phone. */}
            <div className="shrink-0 rounded-lg bg-white p-1.5">
              <QRCodeSvg
                value={MOBILE_APP_URL}
                size={124}
                level="M"
                marginSize={2}
                title={gt`Bottega app for iPhone and Android`}
              />
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </WelcomeSection>
  );
}

function PhoneStep({ step, children }: { readonly step: number; readonly children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="w-3 shrink-0 text-sm text-muted-foreground tabular-nums">{step}</span>
      <div className="flex min-w-0 flex-col items-start gap-2">{children}</div>
    </li>
  );
}

function PhoneConnectLink({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const { isLoaded, isSignedIn, userId } = useAuth({ treatPendingAsSignedOut: false });
  const gt = useGT();
  const loadFailed = useClerkLoadFailed();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const linkState = useCloudLinkState(environmentId);
  const refreshLinkState = useEffectEvent(linkState.refresh);
  // The server rechecks the tunnel every 30 s; read its latest result while this panel is open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 30 s interval that refreshes the cloud link reachability while mounted
  useEffect(() => {
    const interval = window.setInterval(() => refreshLinkState(), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const link = linkState.data;
  // The phone reaches this computer through its tunnel; older servers leave that flag out.
  const shared =
    link !== null &&
    link.linked &&
    link.linkRevoked !== true &&
    link.cloudUserId === userId &&
    link.managedTunnelActive !== false;
  // The server checks the tunnel on its own; until it has, the result is unknown.
  const reachability = shared ? link.reachability?.status : undefined;
  const settingsLink = (label: string) => (
    <Button variant="outline" size="xs" render={<Link to="/settings/access" />}>
      {label}
    </Button>
  );
  if (isSignedIn && link === null && linkState.isPending) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>Checking Bottega Connect…</T>
      </p>
    );
  }
  if (isSignedIn && linkState.error !== null) {
    return (
      <>
        <p className="text-sm text-foreground">
          <T>Could not check Bottega Connect.</T>
        </p>
        {settingsLink(gt`Check Bottega Connect`)}
      </>
    );
  }
  if (isSignedIn && reachability === "reachable") {
    return (
      <p className="flex gap-1.5 text-sm text-foreground">
        <CheckIcon className="mt-0.5 size-4 shrink-0 text-success-foreground" />
        <T>Your phone can reach this computer. Sign in to the app with the same account.</T>
      </p>
    );
  }
  if (isSignedIn && shared && reachability === undefined) {
    return (
      <p className="text-sm text-foreground">
        <T>Bottega Connect is on for this computer. Sign in to the app with the same account.</T>
      </p>
    );
  }
  if (isSignedIn) {
    // Signing in alone does not share this computer, for example after "Not now".
    return (
      <>
        <p className="text-sm text-foreground">
          {shared
            ? gt`Bottega Connect is on, but the app cannot reach this computer.`
            : gt`Signed in. Share this computer so the app can reach it.`}
        </p>
        {settingsLink(shared ? gt`Check Bottega Connect` : gt`Set up Bottega Connect`)}
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-foreground">
        <T>Sign in to Bottega Connect here, then in the app with the same account.</T>
      </p>
      {loadFailed ? (
        <Button variant="outline" size="xs" onClick={retryClerkLoad}>
          <T>Retry sign-in</T>
        </Button>
      ) : (
        <Button variant="outline" size="xs" disabled={!isLoaded} onClick={openAuthPrompt}>
          <T>Sign in to Bottega Connect</T>
        </Button>
      )}
    </>
  );
}

// The ChatGPT card and the CLI card stay one card, so either choice can be undone here.
function OnboardingCodexSetup({
  environmentId,
  provider,
  serverConfig,
  autoStart,
  onAutoStartConsumed,
  onUseCliChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
  readonly serverConfig: WelcomeServerConfig;
  readonly autoStart?: boolean | undefined;
  readonly onAutoStartConsumed?: (() => void) | undefined;
  // True asks for guided setup or the CLI's terminal once Codex has checked the CLI.
  readonly onUseCliChange: (useCli: boolean) => void;
}) {
  const gt = useGT();
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const instanceId = provider.instanceId;
  const instance = serverConfig.settings.providerInstances[instanceId] ?? {
    driver: provider.driver,
    config: {},
  };
  const config =
    instance.config !== null && typeof instance.config === "object" ? instance.config : {};
  const mode = readCodexSetupMode(config);
  // bottega: A failed save shows in the dialog, not in a toast.
  const [saveError, setSaveError] = useState<string | null>(null);
  const changeMode = (setupMode: "managed" | "existing") => {
    // "Use existing CLI" also opens a terminal to install or sign in to the CLI.
    onUseCliChange(setupMode === "existing");
    setSaveError(null);
    const unchanged = mode === setupMode && provider.enabled;
    if (unchanged || !readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    // One-instance upsert keeps a provider another client added in the meantime.
    void persistProviderInstance({
      operation: "upsert",
      instanceId,
      instance: { ...instance, enabled: true, config: { ...config, enabled: true, setupMode } },
    }).then((result) => {
      if (result._tag === "Failure") {
        onUseCliChange(false);
        if (!isAtomCommandInterrupted(result)) {
          const cause = squashAtomCommandFailure(result);
          const title = gt`Could not save Codex setup.`;
          setSaveError(cause instanceof Error ? `${title} ${cause.message}` : title);
        }
      }
    });
  };
  // bottega: Wait until both server settings and the live provider snapshot reflect managed Codex before auto-starting setup.
  const waitingForManagedProvider =
    Boolean(autoStart) && (mode !== "managed" || !isManagedCodexProvider(provider));
  return (
    <CodexSetupSection
      presentation="onboarding"
      environmentId={environmentId}
      instanceId={instanceId}
      provider={waitingForManagedProvider ? undefined : provider}
      mode={autoStart ? "managed" : mode}
      enabled={provider.enabled}
      readOnly={!canManageProviders}
      existingCliDisabled={
        !canOperateTerminal && !(canManageProviders && provider.setup?.canInstall === true)
      }
      externalError={saveError}
      {...(autoStart !== undefined ? { autoStart } : {})}
      {...(onAutoStartConsumed !== undefined ? { onAutoStartConsumed } : {})}
      onModeChange={changeMode}
    />
  );
}

// bottega: One line per agent: the status lives in the action on the right.
function AgentRow({
  provider,
  action,
  compact = false,
}: {
  readonly provider: ServerProvider;
  readonly action: ReactNode;
  // A row among the agents to add.
  readonly compact?: boolean;
}) {
  const name = agentName(provider);
  return (
    <div className={cn("flex items-center gap-3", compact ? "min-h-9" : "min-h-10 py-1")}>
      <RowIcon>
        <ProviderInstanceIcon
          driverKind={provider.driver}
          displayName={name}
          iconClassName={compact ? "size-4" : "size-[18px]"}
        />
      </RowIcon>
      <span
        className={cn("min-w-0 flex-1 truncate text-sm text-foreground", !compact && "font-medium")}
      >
        {name}
      </span>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

/** The desktop app links `t3` on a fresh install; this puts its folder on PATH when it is not. */
function CliPathSetup() {
  const { state, busy, run } = useDesktopCliCommand();
  const setup = state?.pathSetup;
  if (!setup) return null;
  return (
    <div className="flex min-h-10 items-center gap-3">
      <RowIcon>
        <TerminalIcon className="size-4" />
      </RowIcon>
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        {setup.added ? (
          <T>
            Added to <Var>{setup.file}</Var>. Open a new terminal to use{" "}
            <code className="font-mono">bottega</code>.
          </T>
        ) : (
          <T>
            Use <code className="font-mono">bottega</code> from any terminal. Adds one line to{" "}
            <Var>{setup.file}</Var>.
          </T>
        )}
      </p>
      {setup.added ? null : (
        <Button size="xs" variant="outline" disabled={busy} onClick={() => run("addToPath")}>
          <T>Add to PATH</T>
        </Button>
      )}
    </div>
  );
}
