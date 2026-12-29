/**
 * [INPUT]: Router matches, client state, and the workspace shell and app hosts.
 * [OUTPUT]: The root route and shared providers for the web and desktop clients.
 * [POS]: Mounts onboarding and the app shell around the active route.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Resume pending revocations on the original client after a reconnect.
import { BaseRevocations } from "~/bottega/baseAccess/BaseRevocations";
import { useBroadcastMode } from "~/hooks/useBroadcastMode";
import type { ServerLifecycleWelcomePayload } from "@t3tools/contracts/server";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  Outlet,
  Link,
  redirect,
  createRootRoute,
  type ErrorComponentProps,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
// bottega: Hide desktop join request notices while connect-host-requests is off.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { type M, msg, T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

// bottega: Independent App windows use their own bare route.
import { appWindowEnvironment, isAppWindowPath } from "../bottega/apps/routes/appWindowPath";
// bottega: Active Settings pages can return to a parent view through the app sidebar.
import { SettingsBackActionProvider } from "../bottega/sidebar/SettingsBackAction";
import { APP_DISPLAY_NAME, APP_VERSION } from "../branding";
import { AppSidebarLayout } from "../components/AppSidebarLayout";
import { CommandPalette } from "../components/CommandPalette";
import { CustomSnoozeDialogHost, UseInAnotherAppDialogHost } from "../components/LazyRootDialogs";
import { AddProjectToMachineDialogHost } from "../components/AddProjectToMachineDialog";
import { ThreadHandoffDialogHost } from "../components/chat/ThreadHandoffDialog";
// bottega: Mount project move dialog, subscriptions, folder-reopen notice, and recovery toasts.
import { ProjectMoveHost, ProjectMoveSubscriptions } from "../bottega/projectMove/ProjectMoveHost";
// bottega: Mount the global H1 Action Composer dialog host for In-Place Action Cards.
import { ActionComposerDialogHost } from "../bottega/actions/ActionComposerDialog";
import { ThreadGroupDialogHost } from "../components/ThreadGroupDialog";
import { ThreadPopoutHost } from "../components/ThreadPopoutHost";
import { GuestShareDialogHost } from "../components/chat/GuestShareControls";
import { ThreadWorkspaceDialogHost } from "../components/chat/ThreadWorkspaceDialog";
import { ConfirmDialogHost } from "../components/ConfirmDialogHost";
import { WorktreeLayoutApprovalDialogHost } from "../components/WorktreeLayoutApprovalDialogHost";
import { DevReplayHost } from "../components/DevReplayHost";
import { FirstRunGate } from "../components/onboarding/FirstRunGate";
import { ConnectOnboardingDialogHost } from "../components/cloud/ConnectOnboardingDialogHost";
import { RelayClientInstallDialog } from "../components/cloud/RelayClientInstallDialog";
import { SshPasswordPromptDialog } from "../components/desktop/SshPasswordPromptDialog";
import { SnapShotCoordinator } from "../components/desktop/SnapShotCoordinator";
import { DesktopAppActivationCoordinator } from "../components/desktop/DesktopAppActivationCoordinator";
import { DesktopWebLinkCoordinator } from "../components/desktop/DesktopWebLinkCoordinator";
import { RunningThreadKeepAlive } from "../components/desktop/RunningThreadKeepAlive";
import { ReopenClosedViewShortcut } from "../components/ReopenClosedViewShortcut";
import { isShellLessPage } from "../components/sidebar/mainAppLocation";
import { ProjectCloneToastCoordinator } from "../components/ProjectCloneToastCoordinator";
import { DesktopHostRequestNotice } from "../components/cloud/HostRequests";
import { ConnectDeviceApprovalCoordinator } from "../components/ConnectDeviceApprovalCoordinator";
// bottega: A paused computer asks its server to check the plan when the window comes back.
import { PausedHostPlanCheck } from "../bottega/connect/PausedHostPlanCheck";
// bottega: After repeated short drops behind a proxy, offer the rules that go around it.
import { UnsteadyConnectionHint } from "../bottega/connect/UnsteadyConnectionHint";
// bottega: Show only device-wide connection issues globally.
import { EnvironmentConnectionToastCoordinator } from "../bottega/toast/EnvironmentConnectionToastCoordinator";
// bottega: Surface the Apple Silicon Rosetta architecture warning in the bottom-right toast slot.
import { DesktopArchitectureToastCoordinator } from "../bottega/toast/DesktopArchitectureToastCoordinator";
// bottega: Surface severe host memory and disk pressure in the bottom-right toast slot.
import { HostPressureToastCoordinator } from "../bottega/toast/HostPressureToastCoordinator";
import { ChatGptWelcomeCoordinator } from "../components/settings/ChatGptWelcomeCoordinator";
import { ThemeEditorHost } from "../components/settings/ThemeEditorHost";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Button } from "../components/ui/button";
import { SharedTooltipProvider } from "../components/ui/shared-tooltip";
import { AnchoredToastProvider, ToastProvider } from "../components/ui/toast";
import { isElectron } from "../env";
import { cn } from "../lib/utils";
import { useClientSettings } from "../hooks/useSettings";
import {
  deriveLogicalProjectKeyFromSettings,
  derivePhysicalProjectKeyFromPath,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { useUiStateStore } from "../uiStateStore";
import { configureClientTracing } from "../observability/clientTracing";
import { resolveInitialServerAuthGateState } from "../environments/primary";
import { GUEST_PAGE_PATH } from "../guestPage";
import { hasHostedPairingRequest, isHostedStaticApp } from "../hostedPairing";
import { useHostedPromptLinkLanding } from "../components/promptLinks/HostedPromptLinkLanding";
import { isLocalEnvironmentDisabled } from "../localEnvironment";
import { useAtomValue } from "@effect/atom-react";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerConfigAtom, primaryServerWelcomeAtom } from "../state/server";
import { readProject } from "../state/entities";

import { getDesktopSnapShotBridge } from "../lib/desktopSnapShot";
import { isChunkLoadError } from "../lib/chunkReloadGuard";
import { shouldResumeSnapShotSetupOnStartup } from "../lib/snapShotSetupResume";

// Confirming a hosted pairing link strips its token from the URL, which reloads the routes; the
// page must stay on its result instead of falling through to the hosted app.
let hostedPairingPageOpened = false;

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    if (location.pathname !== "/pair") hostedPairingPageOpened = false;
    // Guest links open on the owner's tunnel host in a browser with no T3 session, and must
    // not trigger pairing or an environment connection.
    if (location.pathname === GUEST_PAGE_PATH) {
      return {
        authGateState: {
          status: "guest",
        } as const,
      };
    }

    if (
      location.pathname === "/pair" &&
      (hostedPairingPageOpened || hasHostedPairingRequest(new URL(window.location.href)))
    ) {
      hostedPairingPageOpened = true;
      return {
        authGateState: {
          status: "hosted-pairing",
        } as const,
      };
    }

    const rendererUrl = new URL(window.location.href);
    // bottega: A remote App window authenticates against its paired environment.
    if (
      isLocalEnvironmentDisabled() ||
      isHostedStaticApp(rendererUrl) ||
      appWindowEnvironment(rendererUrl)
    ) {
      return {
        authGateState: {
          status: "hosted-static",
        } as const,
      };
    }

    const authGateState = await resolveInitialServerAuthGateState();
    if (authGateState.status === "authenticated") {
      // Idempotent, so every navigation can ask for it.
      void configureClientTracing();
    }
    if (
      authGateState.status === "authenticated" &&
      // bottega: An independent App window cannot resume workspace setup.
      !isAppWindowPath(location.pathname) &&
      getDesktopSnapShotBridge() &&
      shouldResumeSnapShotSetupOnStartup() &&
      location.pathname !== "/settings/snap-shot"
    ) {
      throw redirect({ to: "/settings/snap-shot", replace: true });
    }
    return {
      authGateState,
    };
  },
  component: RootRouteView,
  errorComponent: RootRouteErrorView,
  notFoundComponent: RootRouteNotFoundView,
  head: () => ({
    meta: [{ name: "title", content: APP_DISPLAY_NAME }],
  }),
});

function RootRouteNotFoundView() {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-lg font-medium text-foreground">
          <T>Page not found</T>
        </h1>
        <p className="text-sm text-muted-foreground">
          <T>
            This link doesn't point to a page in <Var>{APP_DISPLAY_NAME}</Var>. Go home to choose a
            project or start a thread.
          </T>
        </p>
        <Button render={<Link to="/" replace />}>
          <T>Go home</T>
        </Button>
      </div>
    </main>
  );
}

function RootRouteView() {
  useBroadcastMode(window);
  // Above every branch: app services raise toasts for the whole page, so the surface they write to
  // must not unmount when the root switches branches (for example /welcome to the app shell).
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        {/* One tooltip for every trigger in the app: mounting a tooltip per trigger made opening a
            thread, panel or message pay for tooltips nobody hovers. */}
        <SharedTooltipProvider>
          <RootRouteBranch />
        </SharedTooltipProvider>
      </AnchoredToastProvider>
    </ToastProvider>
  );
}

function RootRouteBranch() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { authGateState } = Route.useRouteContext();
  const primaryEnvironmentAuthenticated = authGateState.status === "authenticated";
  // A sync IPC read; the setting only changes across a relaunch.
  const [localEnvironmentDisabled] = useState(isLocalEnvironmentDisabled);
  const isWelcome = /^\/welcome\/?$/.test(pathname);
  // Once true, stays true: a visit to /welcome means the bootstrap already chose a route.
  const [returningFromWelcome, setReturningFromWelcome] = useState(isWelcome);
  if (isWelcome && !returningFromWelcome) setReturningFromWelcome(true);
  const hostedPromptLinkLanding = useHostedPromptLinkLanding(
    authGateState.status === "hosted-static",
  );

  // bottega: Independent App windows keep authentication, subscribe to live project moves, and omit the workspace shell.
  if (isAppWindowPath(pathname)) {
    return (
      <>
        {authGateState.status === "authenticated" || authGateState.status === "hosted-static" ? (
          <ProjectMoveSubscriptions />
        ) : null}
        <Outlet />
      </>
    );
  }

  if (isShellLessPage(pathname)) return <Outlet />;

  // Handle links before onboarding redirects lose them.
  if (hostedPromptLinkLanding !== null) {
    return hostedPromptLinkLanding;
  }

  if (authGateState.status !== "authenticated" && authGateState.status !== "hosted-static") {
    return <Outlet />;
  }

  // Settings can reopen /welcome mid-session, so it mounts everything the app does except the
  // first-run gate and the event router, whose first navigation would leave the page.
  const appHosts = (
    <>
      {/* Pairing links confirm through ConfirmDialogHost, so this mounts alongside it. */}
      {primaryEnvironmentAuthenticated || localEnvironmentDisabled ? (
        <DesktopWebLinkCoordinator />
      ) : null}
      {isElectron ? <RunningThreadKeepAlive /> : null}
      <RelayClientInstallDialog />
      <ConnectOnboardingDialogHost />
      <SshPasswordPromptDialog />
      <SnapShotCoordinator />
      <ReopenClosedViewShortcut />
      {/* Each of these draws in the window the user works in when it opens: see DialogWindow. */}
      <ConfirmDialogHost />
      <WorktreeLayoutApprovalDialogHost />
      <CustomSnoozeDialogHost />
      <ThreadGroupDialogHost />
      <GuestShareDialogHost />
      <ThreadHandoffDialogHost />
      {/* bottega: Mount project move dialog, live subscriptions, and non-blocking toasts. */}
      {/* bottega: Revocations also run when no conversation is active. */}
      <BaseRevocations />
      <ProjectMoveHost />
      {/* bottega: Mount the unified H1 confirmation dialog host for In-Place Action Cards. */}
      <ActionComposerDialogHost />
      <ThreadWorkspaceDialogHost />
      <ProjectCloneToastCoordinator />
      <ConnectDeviceApprovalCoordinator />
      {/* bottega: A paused computer asks the relay now when the app opens on it, so it returns at once. */}
      <PausedHostPlanCheck />
      {/* bottega: Keep individual computers’ recovery messages in context. */}
      <EnvironmentConnectionToastCoordinator />
      {/* bottega: After repeated short drops behind a proxy, offer the rules that go around it. */}
      {isElectron ? <UnsteadyConnectionHint /> : null}
      {/* bottega: Surface the Apple Silicon Rosetta architecture warning in the bottom-right toast slot. */}
      <DesktopArchitectureToastCoordinator />
      {/* bottega: Surface severe host memory and disk pressure in the bottom-right toast slot. */}
      <HostPressureToastCoordinator />
      {/* bottega: Keep desktop join request notices hidden while connect-host-requests is off. */}
      {isElectron && !isHidden("connect-host-requests") ? <DesktopHostRequestNotice /> : null}
      <AddProjectToMachineDialogHost />
      <UseInAnotherAppDialogHost />
      {import.meta.env.DEV && primaryEnvironmentAuthenticated ? <DevReplayHost /> : null}
    </>
  );
  const appShell = (
    <CommandPalette>
      {/* bottega: Share Back between the Settings sidebar and its routed content. */}
      <SettingsBackActionProvider>
        {/* Setup starts with an empty workspace, so the Welcome page has no thread list. */}
        <AppSidebarLayout showSidebar={!isWelcome}>
          <Outlet />
        </AppSidebarLayout>
      </SettingsBackActionProvider>
      {/* Beside the layout, so a pop-out does not read the main window's sidebar state. */}
      <ThreadPopoutHost />
    </CommandPalette>
  );

  return (
    <>
      <ChatGptWelcomeCoordinator />
      {/* Outside the Welcome/app branch: leaving Welcome remounts that subtree, which would drop
          an activation in flight, such as the one that opens a project from Welcome. */}
      {primaryEnvironmentAuthenticated || localEnvironmentDisabled ? (
        <DesktopAppActivationCoordinator />
      ) : null}
      {isWelcome ? (
        <>
          {appHosts}
          {appShell}
        </>
      ) : (
        <FirstRunGate
          enabled={primaryEnvironmentAuthenticated}
          hostedStatic={authGateState.status === "hosted-static"}
        >
          {appHosts}
          {primaryEnvironmentAuthenticated ? (
            <EventRouter skipInitialBootstrapNavigation={returningFromWelcome} />
          ) : null}
          {appShell}
        </FirstRunGate>
      )}
      {/* Above both shells and the router, so drafts survive navigation, including to /welcome. */}
      <ThemeEditorHost />
    </>
  );
}

function RootRouteErrorView({ error }: ErrorComponentProps) {
  useBroadcastMode(window);
  const router = useRouter();
  const gt = useGT();
  const message = errorMessage(error, useMessages()) ?? gt`An unexpected router error occurred.`;
  // Router pathname rather than window.location: desktop uses hash history, where the window path is always "/".
  const pathname = useLocation({ select: (location) => location.pathname });
  const report = errorReport(error, pathname);
  const restoreBundledFrontend = window.desktopBridge?.isCustomFrontend?.()
    ? window.desktopBridge.restoreBundledFrontend
    : undefined;

  // bottega: Render route errors directly on the app surface without a modal card or brand logo.
  return (
    <main
      className={cn(
        "flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background surface-grain px-6 py-12 text-foreground",
        isElectron && "drag-region",
      )}
    >
      <div className="w-full max-w-xl [-webkit-app-region:no-drag]">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight text-foreground">
          {gt`Something went wrong.`}
        </h1>
        <p className="mt-2 break-words text-sm leading-relaxed text-muted-foreground">{message}</p>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() =>
              isChunkLoadError(error) ? window.location.reload() : void router.invalidate()
            }
          >
            <T>Try again</T>
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            <T>Reload app</T>
          </Button>
          {restoreBundledFrontend ? (
            <Button size="sm" variant="outline" onClick={() => void restoreBundledFrontend()}>
              <T>Use bundled frontend</T>
            </Button>
          ) : null}
        </div>

        <div className="mt-8 overflow-hidden rounded-xl border border-border/60 bg-muted/35">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2">
            <p className="text-xs font-medium text-muted-foreground">
              <T>Error report</T>
            </p>
            <CopyErrorButton report={report} />
          </div>
          <pre className="max-h-72 overflow-auto px-3.5 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground/80">
            {report}
          </pre>
        </div>
      </div>
    </main>
  );
}

function CopyErrorButton({ report }: { report: string }) {
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "error-report",
      unavailableMessage: msg("Clipboard API is unavailable while copying error-report."),
      failureMessage: msg("Failed to copy error-report to the clipboard."),
    },
  });
  const gt = useGT();

  return (
    <Button size="xs" variant="ghost" onClick={() => copyToClipboard(report)}>
      {isCopied ? <CheckIcon className="text-success" /> : <CopyIcon />}
      {isCopied ? gt`Copied` : gt`Copy error`}
    </Button>
  );
}

function errorMessage(error: unknown, m: M): string | null {
  const detail = errorDisplayMessage(error, m);
  if (detail !== null) return detail;

  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  return null;
}

function errorDetails(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error, null, 2);
  } catch {
    // oxlint-disable-next-line t3code/no-untranslated-copy -- error report pasted into bug reports
    return "No additional error details are available.";
  }
}

const MAX_ERROR_CAUSE_DEPTH = 5;

// Use only pathname to keep query tokens off the clipboard.
function errorReport(error: unknown, pathname: string): string {
  const lines = [
    `${APP_DISPLAY_NAME} ${APP_VERSION}`,
    `Path: ${pathname}`,
    `Time: ${new Date().toISOString()}`,
    "",
    errorDetails(error),
  ];
  let cause = error instanceof Error ? error.cause : undefined;
  for (let depth = 0; cause !== undefined && depth < MAX_ERROR_CAUSE_DEPTH; depth += 1) {
    lines.push("", "Caused by:", errorDetails(cause));
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return lines.join("\n");
}

function EventRouter({
  skipInitialBootstrapNavigation,
}: {
  readonly skipInitialBootstrapNavigation: boolean;
}) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (loc) => loc.pathname });
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const serverWelcome = useAtomValue(primaryServerWelcomeAtom);
  const readPathname = useEffectEvent(() => pathname);
  const handledBootstrapThreadIdRef = useRef<string | null>(null);
  const skipInitialBootstrapNavigationRef = useRef(skipInitialBootstrapNavigation);

  const handleWelcome = useEffectEvent((payload: ServerLifecycleWelcomePayload | null) => {
    if (!payload) return;

    void (async () => {
      if (!payload.bootstrapProjectId || !payload.bootstrapThreadId) {
        return;
      }
      const serverConfig = appAtomRegistry.get(primaryServerConfigAtom);
      const bootstrapProject = readProject(
        scopeProjectRef(payload.environment.environmentId, payload.bootstrapProjectId),
      );
      const bootstrapProjectKey =
        (bootstrapProject
          ? deriveLogicalProjectKeyFromSettings(bootstrapProject, projectGroupingSettings)
          : null) ??
        (serverConfig?.cwd
          ? derivePhysicalProjectKeyFromPath(payload.environment.environmentId, serverConfig.cwd)
          : null) ??
        scopedProjectKey(
          scopeProjectRef(payload.environment.environmentId, payload.bootstrapProjectId),
        );
      useUiStateStore.getState().setProjectExpanded(bootstrapProjectKey, true);

      if (readPathname() !== "/") {
        return;
      }
      if (skipInitialBootstrapNavigationRef.current) {
        skipInitialBootstrapNavigationRef.current = false;
        handledBootstrapThreadIdRef.current = payload.bootstrapThreadId;
        return;
      }
      if (handledBootstrapThreadIdRef.current === payload.bootstrapThreadId) {
        return;
      }
      await navigate({
        to: "/$environmentId/$threadId",
        params: {
          environmentId: payload.environment.environmentId,
          threadId: payload.bootstrapThreadId,
        },
        replace: true,
      });
      handledBootstrapThreadIdRef.current = payload.bootstrapThreadId;
    })().catch(() => undefined);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- expands the bootstrap project in the UI store and navigates the router on a server welcome
  useEffect(() => {
    handleWelcome(serverWelcome);
  }, [serverWelcome]);

  return null;
}
