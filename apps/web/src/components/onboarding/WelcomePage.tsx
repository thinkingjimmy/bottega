// bottega: Apply the product feature policy at this entry point.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth } from "@clerk/react";
import { useAtomValue } from "@effect/atom-react";
import type {
  AgentSessionProjectCandidate,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScopedProjectRef,
  ServerConfig,
  ServerProvider,
} from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AgentSessionSource,
  AuthProvidersManageScope,
  AuthRelayReadScope,
  AuthRelayWriteScope,
  AuthTerminalOperateScope,
  CommandId,
  AuthOrchestrationOperateScope,
  isManagedDriverAllowed,
  ProviderDriverKind,
  withProviderUsageAccess,
} from "@t3tools/contracts";
import { Link, useBlocker } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  FolderIcon,
  GitBranchIcon,
  LockIcon,
  MessageSquareIcon,
  SmartphoneIcon,
  TerminalIcon,
} from "lucide-react";
import { msg, T, useGT, useLocale, useMessages, Var } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

// bottega: Setup is a two-step scene with a product preview.
import { OnboardingPreview } from "../../bottega/onboarding/OnboardingPreview";
import { OnboardingScene } from "../../bottega/onboarding/OnboardingScene";
// bottega: Set up Antigravity without leaving onboarding.
import { OnboardingAntigravitySetup } from "../../bottega/onboarding/OnboardingAntigravitySetup";
import {
  type OnboardingStep,
  resolveOnboardingStep,
  resolveOnboardingSteps,
  toggleAllOnboardingProjects,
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
  type ImportProblem,
  type ImportReport,
  OnboardingReadyBody,
  type OnboardingOutcome,
} from "../../bottega/onboarding/OnboardingReady";
import { MOBILE_APP_URL } from "../../branding";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { usePersistEnvironmentProviderInstanceMutation } from "../../hooks/useSettings";
import { useCloudLinkState } from "../../cloud/cloudLinkState";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { retryClerkLoad, useClerkLoadFailed } from "../clerk/clerkLoadFailure";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { completeOnboarding } from "../../onboarding/firstRun";
// bottega: Finish setup by opening a first App project.
import { FirstAppButton } from "../../bottega/home/FirstAppButton";
import {
  groupOnboardingProjects,
  partitionOnboardingProjects,
  onboardingProjectKey,
  resolveOnboardingLandingProject,
  isNewOnboardingProject,
  resolveOnboardingProjectId,
  type OnboardingProjectGroup,
  splitOnboardingProjectPath,
} from "../../onboarding/projectImport.logic";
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
  turnedOnInstance,
  welcomeAgentState,
  welcomeOffersPhone,
} from "../../onboarding/welcomePage.logic";
import {
  StoredWelcomeImportSelection,
  type WelcomeImportSelection,
  welcomeImportSelectionKey,
} from "../../onboarding/welcomeState";
import { newProjectId } from "../../lib/utils";
import { agentSessionImport } from "../../state/agentSessions";
import { readProjects, useProjects, waitForProject } from "../../state/entities";
import { useEnvironment, useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentStateHeldFor } from "../../hooks/useEnvironmentDisconnectDelay";
import { useManagedPolicy } from "../../state/managedPolicy";
import { useProjectScans } from "../../onboarding/useProjectScans";
import { projectEnvironment } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { getProviderSummary } from "../settings/providerStatus";
import { AddProviderInstanceDialog } from "../settings/AddProviderInstanceDialog";
import { useDesktopCliCommand } from "../settings/CliCommandSettingsRow";
import { CodexSetupSection } from "../settings/CodexSetupSection";
import { readCodexSetupMode } from "../settings/CodexSetupSection.logic";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ACPRegistryIcon } from "../Icons";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { QRCodeSvg } from "../ui/qr-code";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { ScrollArea } from "../ui/scroll-area";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { cn } from "../../lib/utils";
import { formatRelativeTime } from "../../timestampFormat";

const SCAN_LIMIT_MESSAGE = msg(
  "Scan limit reached. Some projects or conversations may be missing.",
);

/**
 * First-run page for one computer: its agents, the projects found in agent history, and the
 * phone app. Every part is optional except one ready agent to start chatting.
 */
export function WelcomePage({
  environmentId,
  onDone,
  reviewProjects = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly onDone: (projectRef?: ScopedProjectRef, firstApp?: boolean) => void | Promise<void>;
  readonly reviewProjects?: boolean;
}) {
  const { environments } = useEnvironments();
  const gt = useGT();
  const label =
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    gt("this computer");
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
  // Agent history is read only after the user asks: a saved selection or the Settings import shortcut.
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
  const [isImporting, setIsImporting] = useState(false);
  // True from Start until the landing; leaving earlier would drop the import or the landing.
  const holdPageRef = useRef(false);
  useBlocker({
    shouldBlockFn: () => {
      if (!holdPageRef.current) return false;
      toastManager.add({
        id: "welcome-finishing",
        type: "info",
        title: gt("Finishing setup"),
        description: gt("One moment."),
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
    isImporting,
    setIsImporting,
    holdPageRef,
    onDone: (report) => {
      if (report.problems.length === 0) return finish(report);
      setIsImporting(false);
      setOutcome({ ...report, saveFailed: false });
      return Promise.resolve(true);
    },
  });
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
      projectImport.finishAfterImport();
      return;
    }
    // Stored now, so after a restart mid-import these stay checked even once they exist.
    projectImport.setSelectedKeys(new Set(selected.map((candidate) => candidate.key)));
    void projectImport.runImport(selected);
  };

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
      ? gt("Importing…")
      : gt("Starting…")
    : newCount > 0
      ? gt(
          "{count, plural, one {Import {count} project and start} other {Import {count} projects and start}}",
          { count: newCount },
        )
      : selected.length > 0
        ? gt("Import threads and start")
        : gt("Start without importing");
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
  const startWithoutImporting = (
    <Button variant="ghost-muted" className="-ml-3" disabled={isImporting} onClick={start}>
      <T>Start without importing</T>
    </Button>
  );

  const page =
    outcome !== null
      ? {
          title: outcome.saveFailed ? gt("Almost there") : gt("You're all set"),
          lead: outcome.saveFailed
            ? gt("Bottega could not save your setup. Nothing was lost. Try again.")
            : gt("Bottega is ready on {computer}.", { computer: label }),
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
                  ? gt("Importing…")
                  : outcome.saveFailed
                    ? gt("Try again")
                    : gt("Open Bottega")}
              </Button>
            </>
          ),
        }
      : step === "agents"
        ? {
            title: gt("Welcome to Bottega"),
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
                {agentReady ? null : (
                  <Button
                    variant="ghost-muted"
                    className="-ml-3"
                    disabled={isImporting}
                    onClick={advance}
                  >
                    {hasProjectsStep ? (
                      gt("Continue without an agent")
                    ) : (
                      <T>Start without an agent</T>
                    )}
                  </Button>
                )}
                <span className="flex-1" />
                <Button
                  variant={firstApp ? "outline" : "default"}
                  disabled={!agentReady || isImporting}
                  onClick={advance}
                >
                  {hasProjectsStep ? gt("Continue") : startLabel}
                </Button>
                {hasProjectsStep ? null : firstApp}
              </>
            ),
          }
        : {
            title: gt("Bring your projects along"),
            lead: scanRequested
              ? gt(
                  "Pick the projects to bring from your {sources} history. Their threads come with them.",
                  { sources: importSourcesLabel },
                )
              : gt("Bottega can find your projects in your {sources} history. It reads:", {
                  sources: importSourcesLabel,
                }),
            body: scanRequested ? (
              <div id={`projects:${environmentId}`} className="flex min-h-0 flex-1 flex-col">
                <ProjectsSection
                  environmentId={environmentId}
                  scan={scan}
                  projectImport={projectImport}
                  isImporting={isImporting}
                />
              </div>
            ) : (
              <ProjectsAsk
                usage={projectFind.importSourceCount === 0 ? null : projectFind}
                disabled={isImporting}
              />
            ),
            // bottega: No Back. Skipping the import is the quiet action on the left.
            actions: !scanRequested ? (
              <>
                {startWithoutImporting}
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
                {startWithoutImporting}
                <span className="flex-1" />
                <Button disabled={isImporting} onClick={scan.refresh}>
                  {gt("Try again")}
                </Button>
              </>
            ) : (
              <>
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
      {...workspaceAreaProps("home", 1, gt("Welcome"))}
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

/** Says what the history scan reads before it runs, and offers usage stats alongside. */
function ProjectsAsk({
  usage,
  disabled,
}: {
  readonly usage: ReturnType<typeof useProjectHistoryFind> | null;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const reads = [
    {
      icon: FolderIcon,
      title: gt("Folders you worked in"),
      detail: gt("Each becomes a project in the sidebar."),
    },
    {
      icon: GitBranchIcon,
      title: gt("Their git remotes"),
      detail: gt("So checkouts of one repository stay together."),
    },
    {
      icon: MessageSquareIcon,
      title: gt("Past conversations"),
      detail: gt("They come along as threads you can continue."),
    },
  ];
  return (
    <div className="px-2.5">
      <ul>
        {reads.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="flex items-start gap-3 py-2">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              <span className="block text-sm text-foreground">{title}</span>
              <span className="block text-xs text-muted-foreground">{detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-2.5 border-t border-border py-3 text-xs text-muted-foreground">
        <LockIcon aria-hidden className="size-3.5 shrink-0" />
        {gt("Read on this computer. Nothing is sent anywhere.")}
      </p>
      {/* bottega: Set apart from the list above, so the choice is not missed. */}
      {usage ? (
        <label
          htmlFor={usage.usageCheckboxId}
          className="mt-5 flex cursor-pointer items-start gap-3 border-t border-border pt-4"
        >
          <span className="flex h-5 items-center">
            <Checkbox
              id={usage.usageCheckboxId}
              checked={usage.includeUsage}
              disabled={disabled}
              onCheckedChange={(checked) => usage.setIncludeUsage(Boolean(checked))}
            />
          </span>
          <span>
            <span className="block text-sm text-foreground">{gt("Also show my usage limits")}</span>
            <span className="block text-xs text-muted-foreground">
              {gt("Reads each agent's sign-in to check its limits.")}
            </span>
          </span>
        </label>
      ) : null}
    </div>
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

// Shared by the page (to enable Start) and the agents section, so both agree on what is ready.
function useWelcomeAgents(environmentId: EnvironmentId) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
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
  } | null>(null);
  const [cliTerminalFor, setCliTerminalFor] = useState<ProviderInstanceId | null>(null);
  // The status line's latest news: an agent the dialog just set up, or a change that failed.
  const [notice, setNotice] = useState<{
    readonly tone: "ok" | "err";
    readonly text: string;
  } | null>(null);
  const check = (instanceId?: ProviderInstanceId) =>
    refreshProviders({ environmentId, input: instanceId === undefined ? {} : { instanceId } });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment to refresh its provider list when the environment changes
  useEffect(() => {
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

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
    setNotice({ tone: "ok", text: gt("{agent} is ready.", { agent: agentName(dialogProvider) }) });
  }

  // "Use existing CLI" opens the CLI's terminal once Codex has checked the CLI.
  const cliProvider =
    cliTerminalFor === null
      ? undefined
      : providers?.find((provider) => provider.instanceId === cliTerminalFor);
  const cliStep =
    cliProvider === undefined ? "done" : cliTerminalStep(cliProvider, serverConfig?.settings);
  if (cliProvider !== undefined && cliStep !== "wait") {
    setCliTerminalFor(null);
    if (cliStep === "open" && canOperateTerminal) {
      setDialog({ provider: cliProvider, action: cliAction(cliProvider) });
    }
  }

  const turnOn = async (provider: ServerProvider) => {
    if (serverConfig === null) return;
    setNotice(null);
    const instance = serverConfig.settings.providerInstances[provider.instanceId] ?? {
      driver: provider.driver,
    };
    const result = await persistProviderInstance({
      operation: "upsert",
      instanceId: provider.instanceId,
      instance: turnedOnInstance(instance),
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const cause = squashAtomCommandFailure(result);
        const title = gt("Could not turn on {agent}.", { agent: agentName(provider) });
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
          {gt("Check again")}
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
      ? gt("This connection cannot control terminals.")
      : null,
    !canManageProviders &&
    (acpAllowed ||
      [...found, ...available].some(
        (provider) =>
          stateOf(provider) === "disabled" ||
          welcomeAgentNeedsSetup(provider, serverConfig?.settings),
      ))
      ? gt("This connection cannot manage agents.")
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
    rows.push(<AgentGroupLabel key="label:found">{gt("On this computer")}</AgentGroupLabel>);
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
        {found.length > 0 ? gt("You can add") : gt("Set up an agent")}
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
      {gt("Check again")}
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
                  ? gt("Checking is taking longer than usual.")
                  : readyCount === 0
                    ? gt("Set up one agent to start.")
                    : gt("{ready} ready, {more} more you can add", {
                        ready: readyCount,
                        more: available.length,
                      })}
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
        <ScrollArea scrollFade className="min-h-0 flex-1">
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
                    {showMore ? gt("Show fewer") : gt("Show {count} more", { count: hiddenCount })}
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
          key={`${dialogProvider.instanceId}:${dialogAction.label}`}
          agent={agentName(dialogProvider)}
          action={dialogAction}
          reason={reasonOf(dialogProvider)}
          setupPanel={
            serverConfig === null ? null : dialogProvider.driver === "antigravity" ? (
              <OnboardingAntigravitySetup
                environmentId={environmentId}
                environmentLabel={label}
                provider={dialogProvider}
                config={serverConfig.settings.providerInstances[dialogProvider.instanceId]?.config}
                readOnly={!canManageProviders}
                onEnable={() => void turnOn(dialogProvider)}
              />
            ) : (
              <OnboardingCodexSetup
                environmentId={environmentId}
                provider={dialogProvider}
                serverConfig={serverConfig}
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
  serverConfig: ServerConfig,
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
      toastManager.add({ type: "error", title: gt("Could not save usage access") });
    }
  };
  return { includeUsage, setIncludeUsage, usageCheckboxId, find, importSourceCount };
}

function ProjectsSection({
  environmentId,
  scan,
  projectImport,
  isImporting,
}: {
  readonly environmentId: EnvironmentId;
  readonly scan: ReturnType<typeof useProjectScans>[number] | undefined;
  readonly projectImport: ReturnType<typeof useProjectImport>;
  readonly isImporting: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { label: importSourcesLabel } = useImportSourcesLabel(environmentId);
  const {
    canWrite,
    candidates,
    isNew,
    recent,
    selected,
    selectedKeys,
    setSelectedKeys,
    visibleImportError,
  } = projectImport;
  if (scan === undefined) return null;
  // bottega: The section sits in the setup column, so its states drop the side label.
  if (scan.isPending && candidates.length === 0) {
    return (
      <p className="mx-2.5 flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" />
        <T>
          Looking for projects in your <Var>{importSourcesLabel}</Var> history…
        </T>
      </p>
    );
  }
  const retry = (
    <Button variant="ghost" size="sm" onClick={scan.refresh}>
      <T>Retry</T>
    </Button>
  );
  if (scan.error !== null && candidates.length === 0) {
    return (
      <div
        role="alert"
        className="mx-2.5 flex min-h-10 items-center justify-between gap-3 text-sm text-muted-foreground"
      >
        <span>{gt("Could not check projects. {error}", { error: scan.error })}</span>
        {retry}
      </div>
    );
  }
  if (candidates.length === 0) {
    return scan.data?.truncated ? (
      <p className="mx-2.5 text-xs text-muted-foreground" role="status">
        {m(SCAN_LIMIT_MESSAGE)}
      </p>
    ) : null;
  }

  const allKeys = candidates.map((candidate) => candidate.key);
  // The suggestion is recent new projects, else any new ones, else everything listed.
  const fresh = candidates.filter(isNew);
  const defaultKeys = (recent.length > 0 ? recent : fresh.length > 0 ? fresh : candidates).map(
    (candidate) => candidate.key,
  );
  const suggested =
    selected.length === defaultKeys.length && defaultKeys.every((key) => selectedKeys.has(key));
  // bottega: One header checkbox replaces Select all / Select none; the list scrolls inside.
  return (
    <>
      <div className="mx-2.5 flex min-h-8 shrink-0 items-center justify-between gap-3 border-b border-border pb-2">
        {/* bottega: The same 8px inset as each row, so all checkboxes share one column. */}
        <label className="flex items-center gap-3 px-2 text-xs text-muted-foreground">
          <Checkbox
            aria-label={gt("Select all projects")}
            checked={canWrite && selected.length === candidates.length}
            indeterminate={canWrite && selected.length > 0 && selected.length < candidates.length}
            disabled={isImporting || !canWrite}
            onCheckedChange={() => {
              const next = toggleAllOnboardingProjects(selected.length, allKeys);
              setSelectedKeys(new Set(next.keys), { optedOut: next.optedOut });
            }}
          />
          <span role="status" className="tabular-nums">
            {gt(
              "{selected, plural, one {{selected} of {total} selected} other {{selected} of {total} selected}}",
              { selected: selected.length, total: candidates.length },
            )}
          </span>
        </label>
        {canWrite && !suggested ? (
          <Button
            variant="ghost-muted"
            size="xs"
            disabled={isImporting}
            onClick={() => setSelectedKeys(new Set(defaultKeys))}
          >
            {gt("Use suggested")}
          </Button>
        ) : null}
      </div>
      {canWrite ? (
        <ScrollArea scrollFade className="h-auto min-h-0 shrink">
          <fieldset className="min-w-0 px-2.5 pt-1 pb-2" disabled={isImporting}>
            <ImportCandidateList
              candidates={candidates}
              selectedKeys={selectedKeys}
              onSelectionChange={setSelectedKeys}
            />
          </fieldset>
        </ScrollArea>
      ) : null}
      {scan.data?.truncated ? (
        <p className="mx-2.5 pt-2 text-xs text-muted-foreground" role="status">
          {m(SCAN_LIMIT_MESSAGE)}
        </p>
      ) : null}
      {scan.error !== null ? (
        <div
          role="alert"
          className="mx-2.5 flex shrink-0 items-center justify-between gap-3 pt-2 text-sm text-muted-foreground"
        >
          <span>{gt("Could not check projects again. {error}", { error: scan.error })}</span>
          {retry}
        </div>
      ) : null}
      {visibleImportError ? (
        <p className="mx-2.5 pt-2 text-sm text-destructive">{m(visibleImportError)}</p>
      ) : null}
    </>
  );
}

function PhoneSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <WelcomeSection title={gt("Phone")}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex min-h-10 items-center gap-3 py-1">
          <RowIcon>
            <SmartphoneIcon className="size-4" />
          </RowIcon>
          <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
            <T>Use Bottega on your phone</T>
          </span>
          <CollapsibleTrigger render={<Button variant="ghost-muted" size="xs" />}>
            {open ? gt("Hide") : gt("Set up")}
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
                title={gt("Bottega app for iPhone and Android")}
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
        {settingsLink(gt("Check Bottega Connect"))}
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
            ? gt("Bottega Connect is on, but the app cannot reach this computer.")
            : gt("Signed in. Share this computer so the app can reach it.")}
        </p>
        {settingsLink(shared ? gt("Check Bottega Connect") : gt("Set up Bottega Connect"))}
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
  onUseCliChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
  readonly serverConfig: ServerConfig;
  // True asks for the CLI's install or sign-in terminal once Codex has checked the CLI.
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
          const title = gt("Could not save Codex setup.");
          setSaveError(cause instanceof Error ? `${title} ${cause.message}` : title);
        }
      }
    });
  };
  return (
    <>
      <CodexSetupSection
        presentation="onboarding"
        environmentId={environmentId}
        instanceId={instanceId}
        provider={provider}
        mode={mode}
        enabled={provider.enabled}
        readOnly={!canManageProviders}
        existingCliDisabled={!canOperateTerminal}
        onModeChange={changeMode}
      />
      {saveError ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          {saveError}
        </p>
      ) : null}
    </>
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

const IMPORT_PERMISSION_MESSAGE = msg("This connection cannot import projects or thread history.");

// Creates the selected projects, then imports each one's agent history. Owns retry state so a
// second Start resumes instead of recreating projects.
function useProjectImport({
  scans,
  importSelection,
  onImportSelectionChange,
  isImporting,
  setIsImporting,
  holdPageRef,
  onDone,
}: {
  readonly scans: ReturnType<typeof useProjectScans>;
  readonly importSelection: WelcomeImportSelection | null;
  readonly onImportSelectionChange: (next: WelcomeImportSelection) => void;
  readonly isImporting: boolean;
  readonly setIsImporting: (value: boolean) => void;
  // Blocks leaving the page; onDone releases it before landing.
  readonly holdPageRef: { current: boolean };
  readonly onDone: (report: ImportReport) => Promise<boolean>;
}) {
  const writableEnvironments = useEnvironmentsWithScope(scans, AuthOrchestrationOperateScope);
  const gt = useGT();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  // bottega: Per project, what did not come in; the Ready page lists them.
  const problemsRef = useRef(new Map<string, ImportProblem>());
  // Per project, so a retry that skips finished projects still counts their threads.
  const importedThreadsRef = useRef(new Map<string, number>());
  const importedProjectsRef = useRef(new Map<string, ScopedProjectRef>());
  const projectsWithImportedHistoryRef = useRef(new Map<string, ScopedProjectRef>());
  const lastImportSelectionRef = useRef<ReadonlyArray<string>>([]);
  const projectAttemptsRef = useRef(
    new Map<string, { readonly projectId: ProjectId; readonly commandId: CommandId }>(),
  );
  const importGenerationRef = useRef(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bumps the import generation on mount and unmount so in-flight imports drop stale results
  useEffect(() => {
    importGenerationRef.current += 1;
    return () => {
      importGenerationRef.current += 1;
    };
  }, []);

  const { available: candidates, recent: recentActive } = partitionOnboardingProjects(
    scans.flatMap((scan) =>
      (scan.data?.candidates ?? []).map((candidate) => ({
        ...candidate,
        environmentId: scan.environmentId,
        key: onboardingProjectKey(scan.environmentId, candidate.path),
      })),
    ),
  );
  // Projects already in T3 Code stay in the list, but reopening the page does not import their
  // history again unless the user picks them. The scan can be 30 s old, so the live list decides.
  const projects = useProjects();
  const isNewProject = isNewOnboardingProject(projects);
  const isNew = (candidate: ImportCandidate) => isNewProject(candidate.environmentId, candidate);
  const recent = recentActive.filter(isNew);
  const recentKeys = new Set(recent.map((candidate) => candidate.key));
  const knownKeys = new Set(importSelection?.knownKeys);
  const pickedKeys = new Set(importSelection?.keys);
  const selected = importSelection?.optedOut
    ? []
    : candidates.filter((candidate) =>
        knownKeys.has(candidate.key)
          ? pickedKeys.has(candidate.key)
          : recentKeys.has(candidate.key),
      );
  const selectedKeys = new Set(selected.map((candidate) => candidate.key));
  const setSelectedKeys = (keys: ReadonlySet<string>, { optedOut = false } = {}) =>
    onImportSelectionChange({
      knownKeys: candidates.map((candidate) => candidate.key),
      keys: [...keys],
      optedOut,
    });

  const canWrite = scans.every((scan) => writableEnvironments.has(scan.environmentId));
  const canImport = selected.every((candidate) =>
    writableEnvironments.has(candidate.environmentId),
  );
  const visibleImportError = canWrite && canImport ? "" : IMPORT_PERMISSION_MESSAGE;

  const importedThreadTotal = () =>
    lastImportSelectionRef.current.reduce(
      (total, key) => total + (importedThreadsRef.current.get(key) ?? 0),
      0,
    );

  const report = (projectRef: ScopedProjectRef | undefined): ImportReport => ({
    projectRef,
    importedProjectCount: lastImportSelectionRef.current.filter(
      (key) =>
        importedProjectsRef.current.has(key) || projectsWithImportedHistoryRef.current.has(key),
    ).length,
    importedThreadCount: importedThreadTotal(),
    problems: [...problemsRef.current.values()],
  });

  const finishAfterImport = () => {
    const projectRef = resolveOnboardingLandingProject(
      lastImportSelectionRef.current,
      projectsWithImportedHistoryRef.current,
      importedProjectsRef.current,
    );
    // Busy until setup is saved, so Start cannot run the import again meanwhile.
    setIsImporting(true);
    if (projectRef === undefined) {
      void onDone(report(undefined)).then((completed) => {
        if (!completed) setIsImporting(false);
      });
      return;
    }
    holdPageRef.current = true;
    const importGeneration = importGenerationRef.current;
    // waitForProject gives up after its timeout, so a project that never reaches the client
    // still finishes setup, just without landing in it.
    void waitForProject(projectRef)
      .then(
        () => projectRef,
        () => undefined,
      )
      .then(async (landing) => {
        if (importGeneration !== importGenerationRef.current) {
          holdPageRef.current = false;
          return;
        }
        const completed = await onDone(report(landing));
        if (!completed) setIsImporting(false);
      });
  };

  const runImport = async (selection: typeof candidates) => {
    if (isImporting) return;
    const hasAccess = () =>
      selection.every((candidate) =>
        readEnvironmentScope(candidate.environmentId, AuthOrchestrationOperateScope),
      );
    // The permission message shows from the session's scopes.
    const stopForDeniedAccess = () => setIsImporting(false);
    if (!hasAccess()) {
      stopForDeniedAccess();
      return;
    }
    setIsImporting(true);
    problemsRef.current.clear();
    lastImportSelectionRef.current = selection.map((candidate) => candidate.key);
    const importGeneration = importGenerationRef.current;
    const importedThreads = importedThreadsRef.current;
    const importedProjects = importedProjectsRef.current;
    const projectAttempts = projectAttemptsRef.current;
    const problems = problemsRef.current;
    const failed = (candidate: ImportCandidate, cause: unknown, fallback: string) => {
      problems.set(candidate.key, {
        key: candidate.key,
        title: candidate.title,
        path: candidate.path,
        skippedThreads: null,
        reason: cause instanceof Error && cause.message ? cause.message : fallback,
      });
    };
    const refreshEnvironments = new Set<EnvironmentId>();
    // Resolves false when the run stopped early: a newer run, an unmount, or lost access.
    const importEach = async () => {
      for (const candidate of selection) {
        const { environmentId } = candidate;
        if (importGeneration !== importGenerationRef.current) return false;
        if (!hasAccess()) {
          stopForDeniedAccess();
          return false;
        }
        if (importedProjects.has(candidate.key)) continue;
        let projectId = resolveOnboardingProjectId(readProjects(), environmentId, candidate);
        if (projectId === null) {
          let attempt = projectAttempts.get(candidate.key);
          if (attempt === undefined) {
            const nextProjectId = newProjectId();
            attempt = {
              projectId: nextProjectId,
              commandId: CommandId.make(`onboarding:project:create:${nextProjectId}`),
            };
            projectAttempts.set(candidate.key, attempt);
          }
          projectId = attempt.projectId;
          const result = await createProject({
            environmentId,
            input: {
              projectId,
              commandId: attempt.commandId,
              title: candidate.title,
              workspaceRoot: candidate.path,
              createWorkspaceRootIfMissing: false,
              defaultModelSelection: null,
            },
          });
          if (importGeneration !== importGenerationRef.current) return false;
          if (result._tag !== "Success") {
            if (!isAtomCommandInterrupted(result)) {
              projectAttempts.delete(candidate.key);
              refreshEnvironments.add(environmentId);
              failed(
                candidate,
                result._tag === "Failure" ? squashAtomCommandFailure(result) : null,
                gt("Bottega could not add this project."),
              );
            }
            continue;
          }
        }

        if (!hasAccess()) {
          stopForDeniedAccess();
          return false;
        }
        const threadImportResult = await importThreads({
          environmentId,
          input: { projectId, expectedWorkspaceRoot: candidate.path },
        });
        if (importGeneration !== importGenerationRef.current) return false;
        if (threadImportResult._tag === "Success") {
          importedThreads.set(
            candidate.key,
            (importedThreads.get(candidate.key) ?? 0) + threadImportResult.value.importedCount,
          );
          if (threadImportResult.value.importedCount > 0) {
            projectsWithImportedHistoryRef.current.set(
              candidate.key,
              scopeProjectRef(environmentId, projectId),
            );
          }
          const { skippedCount } = threadImportResult.value;
          if (skippedCount === 0) {
            importedProjects.set(candidate.key, scopeProjectRef(environmentId, projectId));
          } else {
            problems.set(candidate.key, {
              key: candidate.key,
              title: candidate.title,
              path: candidate.path,
              skippedThreads: skippedCount,
              reason: gt(
                "{count, plural, one {{count} thread could not be read from the agent's history.} other {{count} threads could not be read from the agent's history.}}",
                { count: skippedCount },
              ),
            });
          }
        } else if (!isAtomCommandInterrupted(threadImportResult)) {
          projectAttempts.delete(candidate.key);
          refreshEnvironments.add(environmentId);
          failed(
            candidate,
            threadImportResult._tag === "Failure"
              ? squashAtomCommandFailure(threadImportResult)
              : null,
            gt("Could not import this project's threads."),
          );
        }
      }
      return true;
    };
    holdPageRef.current = true;
    const completed = await importEach().finally(() => {
      holdPageRef.current = false;
    });
    if (!completed) return;
    for (const scan of scans) {
      if (refreshEnvironments.has(scan.environmentId)) scan.refresh();
    }
    setIsImporting(false);
    finishAfterImport();
  };

  return {
    canWrite,
    candidates,
    isNew,
    recent,
    selected,
    selectedKeys,
    setSelectedKeys,
    visibleImportError,
    runImport,
    // Runs the last import again; projects that fully came in are skipped.
    retryImport: () => {
      const keys = new Set(lastImportSelectionRef.current);
      return runImport(candidates.filter((candidate) => keys.has(candidate.key)));
    },
    finishAfterImport,
  };
}

type ImportCandidate = AgentSessionProjectCandidate & {
  readonly environmentId: EnvironmentId;
  readonly key: string;
};

// bottega: Two-line rows: the name and age, then the folder and its history, so names never truncate.
function ImportCandidateList({
  candidates,
  selectedKeys,
  onSelectionChange,
}: {
  readonly candidates: ReadonlyArray<ImportCandidate>;
  readonly selectedKeys: ReadonlySet<string>;
  readonly onSelectionChange: (next: ReadonlySet<string>) => void;
}) {
  const gt = useGT();
  const { repositories, other } = groupOnboardingProjects(candidates);
  const setKeys = (keys: ReadonlyArray<string>, checked: boolean) => {
    const next = new Set(selectedKeys);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    onSelectionChange(next);
  };

  return (
    <>
      {repositories.map((group) => (
        <ImportRepositoryGroup
          key={group.key}
          group={group}
          selectedKeys={selectedKeys}
          onToggle={setKeys}
        />
      ))}
      {other.length > 0 ? (
        // bottega: The toolbar already separates the first group from the controls above it.
        <div
          className={
            repositories.length > 0 ? "mt-1 border-t border-dashed border-border pt-1" : undefined
          }
        >
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2 pt-2.5 pb-1 text-xs">
            <FolderIcon className="size-3.5 text-muted-foreground" />
            <span className="text-foreground">{gt("Folders without git")}</span>
            <span className="text-muted-foreground">{gt("They still bring their threads.")}</span>
          </p>
          {other.map((candidate) => (
            <ImportCandidateRow
              key={candidate.key}
              candidate={candidate}
              label={splitOnboardingProjectPath(candidate.path).name}
              checked={selectedKeys.has(candidate.key)}
              onCheckedChange={(checked) => setKeys([candidate.key], checked)}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

// `owner/repo` repeats the owner on every row; the repository's own name is what tells rows apart.
const repositoryName = (label: string) => label.split("/").at(-1) || label;

function ImportRepositoryGroup({
  group,
  selectedKeys,
  onToggle,
}: {
  readonly group: OnboardingProjectGroup<ImportCandidate>;
  readonly selectedKeys: ReadonlySet<string>;
  readonly onToggle: (keys: ReadonlyArray<string>, checked: boolean) => void;
}) {
  const gt = useGT();
  const keys = group.candidates.map((candidate) => candidate.key);
  const selectedCount = keys.filter((key) => selectedKeys.has(key)).length;
  const only = group.candidates[0];
  if (group.candidates.length === 1 && only !== undefined) {
    return (
      <ImportCandidateRow
        candidate={only}
        label={repositoryName(group.label)}
        checked={selectedKeys.has(only.key)}
        onCheckedChange={(checked) => onToggle([only.key], checked)}
      />
    );
  }
  return (
    <>
      <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/40 has-disabled:cursor-default">
        <span className="flex h-5 items-center">
          <Checkbox
            checked={selectedCount === keys.length}
            indeterminate={selectedCount > 0 && selectedCount < keys.length}
            onCheckedChange={(checked) => onToggle(keys, checked === true)}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="min-w-0 text-sm font-medium break-words">
              {repositoryName(group.label)}
            </span>
            <span className="shrink-0 rounded-full border border-border px-1.5 text-2xs text-muted-foreground">
              {gt("{count, plural, one {{count} checkout} other {{count} checkouts}}", {
                count: group.candidates.length,
              })}
            </span>
            <ImportRowAge lastActiveAt={group.lastActiveAt} />
          </span>
          <span className="flex items-center justify-end gap-2 text-2xs text-muted-foreground">
            <ImportRowMeta
              sources={[...new Set(group.candidates.flatMap((candidate) => candidate.sources))]}
              threadCount={group.threadCount}
            />
          </span>
        </span>
      </label>
      {group.candidates.map((candidate) => (
        <ImportCandidateRow
          key={candidate.key}
          candidate={candidate}
          label={splitOnboardingProjectPath(candidate.path).name}
          nested
          checked={selectedKeys.has(candidate.key)}
          onCheckedChange={(checked) => onToggle([candidate.key], checked)}
        />
      ))}
    </>
  );
}

function ProjectPathText({
  path,
  className,
}: {
  readonly path: string;
  readonly className?: string;
}) {
  const { name, parent } = splitOnboardingProjectPath(path);
  return (
    <span className={cn("flex min-w-0 items-baseline font-mono", className)}>
      {parent.length > 0 ? <span className="truncate">{parent}</span> : null}
      <span className="max-w-full shrink-0 truncate">{name}</span>
    </span>
  );
}

function ImportCandidateRow({
  candidate,
  label,
  nested = false,
  checked,
  onCheckedChange,
}: {
  readonly candidate: ImportCandidate;
  readonly label: string;
  readonly nested?: boolean;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/40 has-disabled:cursor-default",
        nested && "pl-9",
      )}
    >
      <span className="flex h-5 items-center">
        <Checkbox checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 text-sm break-words",
              nested ? "text-foreground" : "font-medium",
            )}
          >
            {label}
          </span>
          <ImportRowAge lastActiveAt={candidate.lastActiveAt} />
        </span>
        <span className="flex items-center gap-2 text-2xs text-muted-foreground">
          <Tooltip>
            <TooltipTrigger render={<span className="flex min-w-0 flex-1" />}>
              <ProjectPathText path={candidate.path} />
            </TooltipTrigger>
            <TooltipPopup variant="code">{candidate.path}</TooltipPopup>
          </Tooltip>
          <ImportRowMeta
            sources={nested ? null : candidate.sources}
            threadCount={candidate.threadCount}
          />
        </span>
      </span>
    </label>
  );
}

const IMPORT_SOURCE_NAMES: Record<AgentSessionSource, string> = {
  claudeAgent: "Claude Code",
  codex: "Codex",
  pi: "Pi",
};
// The scan reads only agents that are turned on, so name only those.
function useImportSourcesLabel(environmentId: EnvironmentId) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const sources = AgentSessionSource.literals.filter((source) =>
    providers?.some((provider) => provider.enabled && provider.driver === source),
  );
  return {
    count: sources.length,
    label: new Intl.ListFormat(useLocale(), { type: "conjunction" }).format(
      sources.map((source) => IMPORT_SOURCE_NAMES[source]),
    ),
  };
}

function ImportRowAge({ lastActiveAt }: { readonly lastActiveAt: string | null }) {
  const gt = useGT();
  const messages = useMessages();
  const relative =
    lastActiveAt === null ? null : formatRelativeTime(lastActiveAt, undefined, messages);
  if (relative === null) return null;
  return (
    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
      {relative.suffix === null ? gt("now", { $context: "relative time" }) : relative.value}
    </span>
  );
}

function ImportRowMeta({
  sources,
  threadCount,
}: {
  readonly sources: ReadonlyArray<AgentSessionSource> | null;
  readonly threadCount: number;
}) {
  const gt = useGT();
  return (
    <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
      {AgentSessionSource.literals
        .filter((source) => sources?.includes(source))
        .map((source) => (
          <span key={source} role="img" aria-label={IMPORT_SOURCE_NAMES[source]}>
            <ProviderInstanceIcon
              driverKind={ProviderDriverKind.make(source)}
              displayName={IMPORT_SOURCE_NAMES[source]}
              iconClassName="size-3"
            />
          </span>
        ))}
      {gt("{count, plural, one {{count} thread} other {{count} threads}}", { count: threadCount })}
    </span>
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
