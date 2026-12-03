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
import { CheckIcon, ChevronDownIcon, FolderIcon, SmartphoneIcon, TerminalIcon } from "lucide-react";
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
// bottega: Raw agent errors read as one short line with Details.
import { NoticeDetails } from "../../bottega/notices/NoticeDetails";
import { CommandTerminal } from "../../bottega/notices/CommandTerminal";
import { summarizeProviderDetail } from "../../bottega/notices/providerNotice.logic";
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
  codexNeedsSetup,
  groupWelcomeAgents,
  isBrokenVersion,
  // bottega: Codex and Antigravity share the inline setup slot.
  setupCardProvider,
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
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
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
import { T3Wordmark } from "../T3Wordmark";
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
  const completionErrorToastIdRef = useRef<ReturnType<typeof toastManager.add> | null>(null);
  const finish = (
    projectRef?: ScopedProjectRef,
    importWarning?: string,
    importedThreadCount = 0,
    firstApp = false,
  ) => {
    if (finishingPromiseRef.current !== null) return finishingPromiseRef.current;
    if (completionErrorToastIdRef.current !== null) {
      toastManager.close(completionErrorToastIdRef.current);
      completionErrorToastIdRef.current = null;
    }

    holdPageRef.current = true;
    const completion = completeOnboarding()
      .then(async () => {
        if (completionErrorToastIdRef.current !== null) {
          toastManager.close(completionErrorToastIdRef.current);
          completionErrorToastIdRef.current = null;
        }
        // Release before onDone so its own navigation is not blocked.
        holdPageRef.current = false;
        // bottega: Start the first App with the Create App skill selected.
        await onDone(projectRef, firstApp);
        if (!keepChoicesRef.current) setImportSelection(null);
        if (importWarning) {
          toastManager.add({
            type: "warning",
            title: gt("Some history was not imported"),
            description: importWarning,
            timeout: 0,
          });
        } else if (importedThreadCount > 0) {
          toastManager.add({
            type: "success",
            title: gt(
              "{count, plural, one {Imported {count} thread} other {Imported {count} threads}}",
              { count: importedThreadCount },
            ),
          });
        }
        return true;
      })
      .catch(() => {
        holdPageRef.current = false;
        const errorToast = {
          type: "error",
          title: gt("Could not finish setup"),
          description: gt("Your settings could not be saved. Try again."),
        } as const;
        if (completionErrorToastIdRef.current === null) {
          completionErrorToastIdRef.current = toastManager.add(errorToast);
        } else {
          toastManager.update(completionErrorToastIdRef.current, errorToast);
        }
        return false;
      })
      .finally(() => {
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
    onDone: finish,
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
        : gt("Start", { $context: "verb, finishes setup" });
  const advance = hasProjectsStep ? () => setChosenStep("projects") : start;
  // bottega: The App path stays available on the last step after setting up an agent, unless the
  // product hides it.
  const firstApp =
    agentReady && !isHidden("onboarding-first-app") ? (
      <FirstAppButton
        environmentId={environmentId}
        blocked={isImporting}
        open={(ref) => finish(ref, undefined, 0, true)}
      />
    ) : null;
  const previewProjects = [...selected]
    .sort((a, b) => (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? ""))
    .map((candidate) => ({
      key: candidate.key,
      name: candidate.title,
      lastActiveAt: candidate.lastActiveAt,
    }));
  const previewAgents = welcomeAgents.found
    .filter(
      (provider) => welcomeAgentState(provider, welcomeAgents.serverConfig?.settings) === "ready",
    )
    .map((provider) => ({
      key: provider.instanceId,
      driver: provider.driver,
      name: agentName(provider),
    }));

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt("Welcome"))}
      role="main"
      // bottega: Clip, so nothing can scroll the welcome page out of reach.
      className="h-dvh min-h-0 overflow-clip overscroll-y-none"
    >
      <OnboardingScene
        step={step}
        preview={
          <OnboardingPreview step={step} projects={previewProjects} agents={previewAgents} />
        }
        header={
          step === "agents" ? (
            <>
              {/* bottega: The mark sits on the theme's primary color, unlike the fixed app icon image. */}
              <div className="mb-6 grid size-11 place-items-center rounded-(--bottega-radius-lg) bg-primary text-primary-foreground">
                <T3Wordmark className="size-6" aria-hidden />
              </div>
              <h1 className="text-3xl leading-8.5 font-semibold tracking-tight text-foreground">
                <T>Welcome to Bottega</T>
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                <T>
                  Setting up{" "}
                  <span className="text-foreground">
                    <Var>{label}</Var>
                  </span>
                  .
                </T>{" "}
                {gt("Bottega runs the coding agents you already use. You need one to start.")}
              </p>
            </>
          ) : (
            <>
              {/* Trimmed to the cap height, so the title meets the preview window's top edge. */}
              <h1 className="text-3xl leading-8.5 font-semibold tracking-tight text-foreground [text-box:trim-both_cap_alphabetic]">
                {gt("Bring your projects along")}
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                {scanRequested
                  ? gt(
                      "Pick the projects to bring from your {sources} history. Their threads come with them.",
                      { sources: importSourcesLabel },
                    )
                  : gt(
                      "Bottega can read your {sources} session history to find the folders you worked in, and their git remotes. Their threads come with them.",
                      { sources: importSourcesLabel },
                    )}
              </p>
            </>
          )
        }
        body={
          step === "agents" ? (
            <>
              <AgentsSection
                environmentId={environmentId}
                label={label}
                isPrimary={isPrimary}
                onImportSourceEnabled={() => scans[0]?.refresh()}
              />
              {showPhone ? <PhoneSection environmentId={environmentId} /> : null}
            </>
          ) : scanRequested ? (
            <div id={`projects:${environmentId}`} className="flex min-h-0 flex-1 flex-col">
              <ProjectsSection
                environmentId={environmentId}
                scan={scan}
                projectImport={projectImport}
                isImporting={isImporting}
              />
            </div>
          ) : projectFind.importSourceCount === 0 ? null : (
            <label
              htmlFor={projectFind.usageCheckboxId}
              className="flex items-center gap-3 py-1 text-xs"
            >
              <Checkbox
                id={projectFind.usageCheckboxId}
                checked={projectFind.includeUsage}
                disabled={isImporting}
                onCheckedChange={(checked) => projectFind.setIncludeUsage(Boolean(checked))}
              />
              <span className="text-muted-foreground">
                <T>
                  Also show my usage stats from these agents, which can read their sign-in to check
                  limits
                </T>
              </span>
            </label>
          )
        }
        actions={
          step === "agents" ? (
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
          ) : (
            <>
              <Button
                variant="ghost-muted"
                className="-ml-3"
                disabled={isImporting}
                onClick={() => setChosenStep("agents")}
              >
                {gt("Back")}
              </Button>
              <span className="flex-1" />
              {scanRequested ? (
                <>
                  <Button
                    variant={firstApp ? "outline" : "default"}
                    disabled={isImporting}
                    onClick={start}
                  >
                    {startLabel}
                  </Button>
                  {firstApp}
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    className="whitespace-nowrap"
                    disabled={isImporting}
                    onClick={start}
                  >
                    <T>Start without importing</T>
                  </Button>
                  <Button
                    className="whitespace-nowrap"
                    disabled={isImporting}
                    onClick={() => void projectFind.find(() => setScanRequested(true))}
                  >
                    <T>Import my projects</T>
                  </Button>
                  {firstApp}
                </>
              )}
            </>
          )
        }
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

const INSTALLABLE_DRIVERS = ["codex", "claudeAgent"] as const;
type OnboardingAgentDriver = (typeof INSTALLABLE_DRIVERS)[number];
const isInstallableDriver = (driver: string): driver is OnboardingAgentDriver =>
  (INSTALLABLE_DRIVERS as ReadonlyArray<string>).includes(driver);

interface AgentTerminalSession {
  readonly environmentId: EnvironmentId;
  readonly driver: OnboardingAgentDriver;
  readonly providerInstanceId: ServerProvider["instanceId"];
  readonly cwd: string;
  readonly command: string;
  readonly keybindings: ServerConfig["keybindings"];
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

// bottega: Bring the setup panel into view by scrolling the list only. scrollIntoView also scrolls
// the scene's overflow-hidden parents, which the user cannot scroll back, so the page got stuck.
const revealInList = (node: HTMLElement | null) => {
  const viewport = node?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
  if (!node || !viewport) return;
  const panel = node.getBoundingClientRect();
  const view = viewport.getBoundingClientRect();
  // Keep the agent's own row (about 3rem above the panel) in view.
  const delta = Math.min(panel.bottom - view.bottom + 8, panel.top - view.top - 48);
  if (delta <= 0) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  viewport.scrollBy({ top: delta, behavior: reduce ? "auto" : "smooth" });
};

const ACP_REGISTRY_DRIVER_KIND = ProviderDriverKind.make("acpRegistry");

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
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const persistProviderInstance = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const [terminalSession, setTerminalSession] = useState<AgentTerminalSession | null>(null);
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  const [addingProvider, setAddingProvider] = useState(false);
  // bottega: Keep one agent setup card open in the list.
  const [setupId, setSetupId] = useState<ProviderInstanceId | null>(null);
  const [cliTerminalFor, setCliTerminalFor] = useState<ProviderInstanceId | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment to refresh its provider list when the environment changes
  useEffect(() => {
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

  // Opened once the finished checks find nothing, since adding an agent is then the task. A first
  // status can be wrong, so this waits for the checks, and a later check never closes it.
  if (moreOpen === null && !checking && found.length === 0) setMoreOpen(true);
  const showMore = moreOpen ?? false;
  const acpAllowed = isManagedDriverAllowed(serverConfig?.managedPolicy, ACP_REGISTRY_DRIVER_KIND);
  const stateOf = (provider: ServerProvider) => welcomeAgentState(provider, serverConfig?.settings);
  const needsInstallOrSignIn = (provider: ServerProvider) => {
    const state = stateOf(provider);
    return (
      isInstallableDriver(provider.driver) &&
      !isBrokenVersion(provider) &&
      (state === "install" || state === "signIn")
    );
  };
  // bottega: Hold the setup card open while an installing agent moves between groups.
  const [lastSetupProvider, setLastSetupProvider] = useState<ServerProvider | null>(null);
  const listedSetupProvider =
    setupId === null ? undefined : providers?.find((provider) => provider.instanceId === setupId);
  if (listedSetupProvider !== undefined && listedSetupProvider !== lastSetupProvider) {
    setLastSetupProvider(listedSetupProvider);
  }
  const setupProvider = setupCardProvider({
    providers,
    instanceId: setupId,
    last: lastSetupProvider,
    settings: serverConfig?.settings,
  });
  // Once the card closes, a later status change does not reopen it and move the page.
  if (listedSetupProvider !== undefined && setupProvider === null) setSetupId(null);

  const openTerminal = (provider: ServerProvider) => {
    if (
      !isInstallableDriver(provider.driver) ||
      serverConfig === null ||
      !readEnvironmentScope(environmentId, AuthTerminalOperateScope)
    )
      return;
    setTerminalSession({
      environmentId,
      driver: provider.driver,
      providerInstanceId: provider.instanceId,
      cwd: serverConfig.cwd,
      // bottega: A CLI that is installed but cannot start is reinstalled, not signed in to.
      command:
        provider.installed && !isBrokenCli(provider)
          ? resolveOnboardingProviderLoginCommand(
              provider,
              serverConfig.settings,
              serverConfig.environment.platform.os,
            )
          : resolveOnboardingProviderInstallCommand(
              provider.driver,
              serverConfig.environment.platform.os,
            ),
      keybindings: serverConfig.keybindings,
    });
  };

  // "Use existing CLI" opens the CLI's terminal once Codex has checked the CLI.
  const cliProvider =
    cliTerminalFor === null
      ? undefined
      : providers?.find((provider) => provider.instanceId === cliTerminalFor);
  const cliStep =
    cliProvider === undefined ? "done" : cliTerminalStep(cliProvider, serverConfig?.settings);
  if (cliProvider !== undefined && cliStep !== "wait") {
    setCliTerminalFor(null);
    if (cliStep === "open") openTerminal(cliProvider);
  }
  // bottega: Once the install or sign-in leaves the agent ready, its terminal has nothing left to
  // show; the row's Ready says it worked.
  const terminalProvider =
    terminalSession === null
      ? undefined
      : providers?.find((provider) => provider.instanceId === terminalSession.providerInstanceId);
  if (terminalProvider !== undefined && stateOf(terminalProvider) === "ready") {
    setTerminalSession(null);
  }

  const turnOn = async (provider: ServerProvider) => {
    if (serverConfig === null) return;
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
        toastManager.add({
          type: "error",
          title: gt("Could not turn on {agent}", { agent: agentName(provider) }),
          ...(cause instanceof Error ? { description: cause.message } : {}),
        });
      }
      return;
    }
    void refreshProviders({ environmentId, input: { instanceId: provider.instanceId } });
    if (isImportSource(provider.driver)) onImportSourceEnabled();
  };

  // One action per agent, the same in the list and in the grid.
  const actionFor = (provider: ServerProvider) => {
    const state = stateOf(provider);
    const name = agentName(provider);
    const settingsAction = (actionLabel: string) => (
      <Button
        size="xs"
        variant="outline"
        aria-label={gt("{action}: {agent}", { action: actionLabel, agent: name })}
        render={
          <Link
            to="/settings/providers"
            search={{ environmentId, instanceId: provider.instanceId }}
          />
        }
      >
        {actionLabel}
      </Button>
    );
    if (state === "disabled") {
      return (
        <Button
          size="xs"
          variant="outline"
          aria-label={gt("Turn on: {agent}", { agent: name })}
          disabled={!canManageProviders || serverConfig === null}
          onClick={() => void turnOn(provider)}
        >
          <T>Turn on</T>
        </Button>
      );
    }
    // Settings updates a broken CLI the way it was installed, including a custom binary path.
    if (isBrokenVersion(provider))
      return settingsAction(gt("Update", { $context: "verb, updates an agent CLI" }));
    // bottega: Install and sign in under the provider's row.
    if (serverConfig !== null && welcomeAgentNeedsSetup(provider, serverConfig.settings)) {
      const open = setupId === provider.instanceId;
      return (
        <Button
          size="xs"
          variant="outline"
          aria-label={gt("Set up: {agent}", { agent: name })}
          aria-expanded={open}
          onClick={() => setSetupId(open ? null : provider.instanceId)}
        >
          <T>Set up</T>
        </Button>
      );
    }
    if (needsInstallOrSignIn(provider)) {
      return (
        <TerminalAction
          name={name}
          signIn={state === "signIn"}
          disabled={
            terminalSession?.providerInstanceId === provider.instanceId ||
            serverConfig === null ||
            !canOperateTerminal
          }
          onClick={() => openTerminal(provider)}
        />
      );
    }
    return settingsAction(
      state === "signIn" ? gt("Sign in") : state === "attention" ? gt("Details") : gt("Set up"),
    );
  };

  const notes = [
    !canOperateTerminal &&
    [...found, ...available].some(
      (provider) =>
        needsInstallOrSignIn(provider) || codexNeedsSetup(provider, serverConfig?.settings),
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

  // bottega: One status line, then a fixed-height list that scrolls inside, so nothing below it
  // moves when the checks finish or the list grows.
  const shownAvailable = showMore ? available : available.slice(0, AVAILABLE_PREVIEW_COUNT);
  const hiddenCount = available.length - shownAvailable.length;
  const stillChecking = checking && found.length === 0;
  // A re-check keeps the list the user is working in; placeholders only stand in for an empty one.
  const nothingToList = stillChecking && available.length === 0;
  // bottega: Keep setup cards aligned with their rows and mounted across list moves.
  const setupPanel =
    setupProvider !== null && serverConfig !== null ? (
      <div
        key={`provider-setup:${setupProvider.instanceId}`}
        ref={revealInList}
        className="pb-2 motion-safe:transition-opacity motion-safe:duration-200 motion-safe:starting:opacity-0"
      >
        {setupProvider.driver === "antigravity" ? (
          <OnboardingAntigravitySetup
            environmentId={environmentId}
            environmentLabel={label}
            provider={setupProvider}
            config={serverConfig.settings.providerInstances[setupProvider.instanceId]?.config}
            readOnly={!canManageProviders}
            onEnable={() => void turnOn(setupProvider)}
          />
        ) : (
          <OnboardingCodexSetup
            environmentId={environmentId}
            provider={setupProvider}
            serverConfig={serverConfig}
            onUseCliChange={(useCli) => setCliTerminalFor(useCli ? setupProvider.instanceId : null)}
          />
        )}
      </div>
    ) : null;
  // bottega: The install or sign-in terminal also opens under its agent's row (after the Codex
  // panel), not at the end of the list.
  const terminal =
    terminalSession !== null ? (
      <div
        key={`terminal:${terminalSession.environmentId}:${terminalSession.providerInstanceId}:${terminalSession.driver}`}
        ref={revealInList}
        className="pb-2"
      >
        <CommandTerminal
          environmentId={terminalSession.environmentId}
          providerInstanceId={terminalSession.providerInstanceId}
          cwd={terminalSession.cwd}
          command={terminalSession.command}
          keybindings={terminalSession.keybindings}
          label={gt("Install {agent}", { agent: terminalSession.driver })}
          onCommandFinished={() =>
            void refreshProviders({
              environmentId,
              input: { instanceId: terminalSession.providerInstanceId },
            })
          }
          onClose={() => {
            setTerminalSession(null);
            void refreshProviders({ environmentId, input: {} });
          }}
        />
      </div>
    ) : null;
  const rows: ReactNode[] = [];
  const pushRow = (provider: ServerProvider, compact: boolean) => {
    rows.push(
      <AgentRow
        key={provider.instanceId}
        provider={provider}
        state={stateOf(provider)}
        compact={compact}
        action={actionFor(provider)}
      />,
    );
    if (setupPanel !== null && provider.instanceId === setupProvider?.instanceId) {
      rows.push(setupPanel);
    }
    if (terminal !== null && provider.instanceId === terminalSession?.providerInstanceId) {
      rows.push(terminal);
    }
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
  // The panel's row can briefly leave the list during a re-check; the panel stays at the end then.
  if (setupPanel !== null && !rows.includes(setupPanel)) rows.push(setupPanel);
  if (terminal !== null && !rows.includes(terminal)) rows.push(terminal);
  return (
    <>
      <div
        role="status"
        className="mx-2.5 flex min-h-7 shrink-0 items-center justify-between gap-3 border-b border-border pb-2 text-xs text-muted-foreground tabular-nums"
      >
        {stillChecking ? (
          <span className="flex items-center gap-1.5">
            <Spinner className="size-3" />
            <T>
              Checking <Var>{label}</Var>…
            </T>
          </span>
        ) : (
          <>
            <span>
              {readyCount === 0
                ? gt("Set up one agent to start.")
                : gt("{ready} ready, {more} more you can add", {
                    ready: readyCount,
                    more: available.length,
                  })}
            </span>
            {/* bottega: The label, not the button box, lines up with the rows' right edge. */}
            <Button
              variant="ghost-muted"
              size="xs"
              className="-mr-2"
              onClick={() => void refreshProviders({ environmentId, input: {} })}
            >
              {gt("Check again")}
            </Button>
          </>
        )}
      </div>
      <ScrollArea scrollFade className="h-81 min-h-30 shrink">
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
      {/* bottega: `bottega` on PATH is set up from Settings, not during setup. */}
      {isPrimary && !isHidden("onboarding-cli-path") ? <CliPathSetup /> : null}
      {addingProvider ? (
        <AddProviderInstanceDialog
          open
          environmentId={environmentId}
          environmentLabel={label}
          showMoreProviders
          onOpenChange={setAddingProvider}
          onCreated={(_instanceId, driver) => {
            void refreshProviders({ environmentId, input: {} });
            // A new Claude Code, Codex, or Pi instance can bring more history to import.
            if (isImportSource(driver)) onImportSourceEnabled();
          }}
        />
      ) : null}
    </>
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
  const changeMode = (setupMode: "managed" | "existing") => {
    // "Use existing CLI" also opens a terminal to install or sign in to the CLI.
    onUseCliChange(setupMode === "existing");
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
          toastManager.add({
            type: "error",
            title: gt("Could not save Codex setup"),
            ...(cause instanceof Error ? { description: cause.message } : {}),
          });
        }
      }
    });
  };
  return (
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
  );
}

function TerminalAction({
  name,
  signIn,
  disabled,
  onClick,
}: {
  readonly name: string;
  readonly signIn: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const label = signIn ? gt("Sign in") : gt("Install");
  // bottega: Use the row's text-only style. The setup card shows the terminal command.
  return (
    <Button
      size="xs"
      variant="outline"
      aria-label={gt("{action}: {agent}", { action: label, agent: name })}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

function AgentRow({
  provider,
  state,
  action,
  compact = false,
}: {
  readonly provider: ServerProvider;
  readonly state: ReturnType<typeof welcomeAgentState>;
  readonly action?: ReactNode;
  // A row in the "Add more agents" grid: the button carries the state, so no detail line.
  readonly compact?: boolean;
}) {
  const name = agentName(provider);
  const gt = useGT();
  const messages = useMessages();
  // Claude Code and Codex tiles show Install or Set up; other agents that are on say why not.
  const brokenMessage = isBrokenVersion(provider)
    ? (provider.compatibilityAdvisory?.message ?? null)
    : null;
  const detail =
    state === "install"
      ? isInstallableDriver(provider.driver)
        ? null
        : gt("Not installed")
      : compact || state === "ready" || state === "checking"
        ? null
        : state === "attention"
          ? (provider.unavailableReason ??
            brokenMessage ??
            provider.message ??
            getProviderSummary(provider, messages).headline)
          : (brokenMessage ?? getProviderSummary(provider, messages).headline);
  const shownDetail = detail ? summarizeProviderDetail(detail, messages) : null;
  return (
    <div className={cn("flex items-center gap-3", compact ? "min-h-9" : "min-h-10 py-1")}>
      {/* bottega: Align the status with the start of the row. */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <RowIcon>
            <ProviderInstanceIcon
              driverKind={provider.driver}
              displayName={name}
              iconClassName={compact ? "size-4" : "size-[18px]"}
            />
          </RowIcon>
          <span className={cn("truncate text-sm text-foreground", !compact && "font-medium")}>
            {name}
          </span>
        </div>
        {/* bottega: A long or raw message shows a short line; the full text sits behind Details. */}
        {shownDetail ? (
          <p className="text-xs leading-relaxed break-words text-muted-foreground">
            {shownDetail.summary}
            {shownDetail.details ? (
              <>
                {" "}
                <NoticeDetails text={shownDetail.details} />
              </>
            ) : null}
          </p>
        ) : null}
      </div>
      <div className="shrink-0">
        {state === "ready" ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground">
            <CheckIcon className="size-3.5" />
            <T context="agent status">Ready</T>
          </span>
        ) : state === "checking" ? (
          <span className="text-xs text-muted-foreground">
            <T>Checking…</T>
          </span>
        ) : (
          action
        )}
      </div>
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
  readonly onDone: (
    projectRef?: ScopedProjectRef,
    importWarning?: string,
    importedThreadCount?: number,
  ) => Promise<boolean>;
}) {
  const writableEnvironments = useEnvironmentsWithScope(scans, AuthOrchestrationOperateScope);
  const gt = useGT();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const importThreads = useAtomCommand(agentSessionImport, { reportFailure: false });
  const importWarningRef = useRef("");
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

  const finishAfterImport = () => {
    const projectRef = resolveOnboardingLandingProject(
      lastImportSelectionRef.current,
      projectsWithImportedHistoryRef.current,
      importedProjectsRef.current,
    );
    // Busy until setup is saved, so Start cannot run the import again meanwhile.
    setIsImporting(true);
    if (projectRef === undefined) {
      void onDone(undefined, importWarningRef.current, importedThreadTotal()).then((completed) => {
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
        const completed = await onDone(landing, importWarningRef.current, importedThreadTotal());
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
    importWarningRef.current = "";
    lastImportSelectionRef.current = selection.map((candidate) => candidate.key);
    const importGeneration = importGenerationRef.current;
    const importedThreads = importedThreadsRef.current;
    const importedProjects = importedProjectsRef.current;
    const projectAttempts = projectAttemptsRef.current;
    let importedProjectsCount =
      importedProjects.size > 0
        ? selection.filter((candidate) => importedProjects.has(candidate.key)).length
        : 0;
    let skippedThreadCount = 0;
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
          skippedThreadCount += threadImportResult.value.skippedCount;
          if (threadImportResult.value.importedCount > 0) {
            projectsWithImportedHistoryRef.current.set(
              candidate.key,
              scopeProjectRef(environmentId, projectId),
            );
          }
          if (threadImportResult.value.skippedCount === 0) {
            importedProjectsCount += 1;
            importedProjects.set(candidate.key, scopeProjectRef(environmentId, projectId));
          }
        } else if (!isAtomCommandInterrupted(threadImportResult)) {
          projectAttempts.delete(candidate.key);
          refreshEnvironments.add(environmentId);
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
    const importedThreadCount = importedThreadTotal();
    if (importedProjectsCount < selection.length) {
      if (importedThreadCount > 0 && skippedThreadCount > 0) {
        importWarningRef.current = `${gt(
          "{count, plural, one {Imported {count} thread.} other {Imported {count} threads.}}",
          { count: importedThreadCount },
        )} ${gt(
          "{count, plural, one {{count} thread could not be imported.} other {{count} threads could not be imported.}}",
          { count: skippedThreadCount },
        )}`;
      } else if (skippedThreadCount > 0) {
        importWarningRef.current = gt(
          "{count, plural, one {{count} thread could not be imported.} other {{count} threads could not be imported.}}",
          { count: skippedThreadCount },
        );
      } else if (importedThreadCount > 0) {
        importWarningRef.current = gt(
          "{count, plural, one {Imported {count} thread. Some thread history could not be imported.} other {Imported {count} threads. Some thread history could not be imported.}}",
          { count: importedThreadCount },
        );
      } else {
        importWarningRef.current = gt("Could not import thread history.");
      }
    }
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
