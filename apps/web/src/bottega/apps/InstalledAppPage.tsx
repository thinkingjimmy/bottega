/**
 * [INPUT]: InstalledAppId, environmentId, and live installedApps.get query state.
 * [OUTPUT]: Desktop App runner, built-in Space viewer on other clients, update checks, explicit rollback, pinning, and uninstall.
 * [POS]: Mounted at /apps/installed/:installationId. Enforces D-40 cross-client sandbox boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_RUNTIME_VERSION,
  type AppDetail,
  type InstalledAppDetail,
  type InstalledAppId,
  type InstalledAppPreviewResult,
  type InstalledAppSnapshotId,
} from "@t3tools/contracts/bottega";
import { Link, useNavigate } from "@tanstack/react-router";
import { X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { T, Var, useGT } from "gt-react";
import {
  ChevronLeftIcon,
  DatabaseIcon,
  EllipsisIcon,
  HistoryIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";
import { useContext, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { SpaceAppDataPage } from "../space/SpaceAppDataPage";
import { AppFrame } from "./AppFrame";
import { AppIcon } from "./AppIcon";
import { StandaloneApp, AppPaneToggle } from "./AppPane";
import { resolveEmbedOrigin } from "./appNavigation";
import { AppBrowserShell } from "./browser/AppBrowserShell";
import {
  installedAppsCheckUpdate,
  installedAppsGet,
  installedAppsGetAccess,
  installedAppsPin,
  installedAppsRollback,
  installedAppsUninstall,
  runAppCommand,
} from "./appRpc";
import { useAppReleaseError } from "./useAppReleaseError";

const IDLE_DETAIL = Atom.make<AsyncResult.AsyncResult<InstalledAppDetail, unknown>>(
  AsyncResult.initial(),
);

/**
 * Adapt an InstalledAppDetail into the frame descriptor consumed by AppFrame and AppBrowserShell.
 * All database traffic is strictly routed through `dbTarget: { kind: "appData", environmentId, dataId }`;
 * `projectId` is used only as a client-side scoping key and never sent to project RPCs.
 */
function toFrameAppDetail(detail: InstalledAppDetail): AppDetail {
  return {
    projectId: detail.installationId as unknown as ProjectId,
    projectName: detail.publisher,
    appId: detail.packageId,
    name: detail.name,
    description: detail.description,
    icon: detail.icon,
    pinned: detail.pinned,
    builtIn: false,
    manifest: detail.manifest,
    version: detail.snapshots.length,
    snapshotId: detail.snapshotId,
    ...(detail.desktopChannel ? { desktopChannel: detail.desktopChannel } : {}),
    accessExpiresAt: detail.accessExpiresAt,
    entryUrl: detail.entryUrl,
    fileUrlPrefix: detail.fileUrlPrefix,
    runtimeVersion: APP_RUNTIME_VERSION,
  };
}

export interface InstalledAppPageBackend {
  readonly detailAtom: Atom.Atom<AsyncResult.AsyncResult<InstalledAppDetail, unknown>>;
  readonly pin: (pinned: boolean) => Promise<void>;
  readonly checkUpdate: () => Promise<InstalledAppPreviewResult>;
  readonly rollback: (snapshotId: InstalledAppSnapshotId) => Promise<void>;
  readonly uninstall: () => Promise<{ readonly preservedDataId: InstalledAppDetail["dataId"] }>;
  readonly renewAccess: (assetMount?: string) => Promise<InstalledAppDetail | undefined>;
  readonly onOpenUpdateConfirmation: (
    packageId: InstalledAppDetail["packageId"],
    version: string,
  ) => void;
  readonly onUninstalled: () => void;
}

export function InstalledAppPage({
  installationId,
  environmentId,
  active = true,
  backend,
  isDesktop = isElectron,
}: {
  readonly installationId: InstalledAppId;
  readonly active?: boolean;
  readonly environmentId?: EnvironmentId | undefined;
  readonly backend?: InstalledAppPageBackend | undefined;
  readonly isDesktop?: boolean | undefined;
}) {
  const gt = useGT();
  const errorMessage = useAppReleaseError();
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const resolvedEnvironmentId = environmentId ?? primaryEnvironmentId;

  const embedOrigin = resolveEmbedOrigin();
  const queryAtom =
    backend?.detailAtom ??
    (resolvedEnvironmentId
      ? installedAppsGet({
          environmentId: resolvedEnvironmentId,
          input: {
            installationId,
            ...(embedOrigin === undefined ? {} : { embedOrigin }),
          },
        })
      : IDLE_DETAIL);

  const detailResult = useAtomValue(queryAtom);
  const [uninstallOpen, setUninstallOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const documentKey =
    AsyncResult.isSuccess(detailResult) &&
    detailResult.value.manifest.browser &&
    !detailResult.value.dataUnavailable
      ? JSON.stringify([detailResult.value.snapshotId, detailResult.value.dataId])
      : null;
  // A package update or dataset rebind must not start a different background document.
  const [visibleKey, setVisibleKey] = useState(active ? documentKey : null);
  if (active && documentKey !== visibleKey) setVisibleKey(documentKey);

  const api: InstalledAppPageBackend = backend ?? {
    detailAtom: queryAtom,
    pin: async (pinned) => {
      if (!resolvedEnvironmentId) return;
      await runAppCommand(registry, installedAppsPin, {
        environmentId: resolvedEnvironmentId,
        input: { installationId, pinned },
      });
    },
    checkUpdate: async () => {
      if (!resolvedEnvironmentId) throw new Error("No connected environment.");
      return runAppCommand(registry, installedAppsCheckUpdate, {
        environmentId: resolvedEnvironmentId,
        input: { installationId },
      });
    },
    rollback: async (snapshotId) => {
      if (!resolvedEnvironmentId) return;
      const origin = resolveEmbedOrigin();
      await runAppCommand(registry, installedAppsRollback, {
        environmentId: resolvedEnvironmentId,
        input: {
          installationId,
          snapshotId,
          ...(origin === undefined ? {} : { embedOrigin: origin }),
        },
      });
    },
    uninstall: async () => {
      if (!resolvedEnvironmentId) throw new Error("No connected environment.");
      return runAppCommand(registry, installedAppsUninstall, {
        environmentId: resolvedEnvironmentId,
        input: { installationId },
      });
    },
    renewAccess: async (assetMount) => {
      if (!resolvedEnvironmentId) return undefined;
      const origin = resolveEmbedOrigin();
      return runAppCommand(registry, installedAppsGetAccess, {
        environmentId: resolvedEnvironmentId,
        input: {
          installationId,
          ...(origin === undefined ? {} : { embedOrigin: origin }),
          ...(assetMount ? { renewAssetMount: assetMount } : {}),
        },
      });
    },
    onOpenUpdateConfirmation: (packageId, version) => {
      void navigate({
        to: "/apps/install/$packageId",
        params: { packageId },
        search: {
          version,
          ...(resolvedEnvironmentId && resolvedEnvironmentId !== primaryEnvironmentId
            ? { environmentId: resolvedEnvironmentId }
            : {}),
        },
      });
    },
    onUninstalled: () => {
      void navigate({ to: "/apps" });
    },
  };

  if (!active && (!documentKey || visibleKey !== documentKey || !isDesktop)) return null;
  if (
    AsyncResult.isInitial(detailResult) ||
    (AsyncResult.isWaiting(detailResult) && !AsyncResult.isSuccess(detailResult))
  ) {
    return (
      <SidebarInset>
        <WorkspacePageHeader electron={isDesktop}>
          <Link
            to="/apps"
            className="[-webkit-app-region:no-drag] flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
            <T>Apps</T>
          </Link>
        </WorkspacePageHeader>
        <div role="status" className="grid flex-1 place-items-center text-sm text-muted-foreground">
          <Spinner className="size-5" />
        </div>
      </SidebarInset>
    );
  }

  if (AsyncResult.isFailure(detailResult) || !AsyncResult.isSuccess(detailResult)) {
    return (
      <SidebarInset>
        <WorkspacePageHeader electron={isDesktop}>
          <Link
            to="/apps"
            className="[-webkit-app-region:no-drag] flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
            <T>Apps</T>
          </Link>
        </WorkspacePageHeader>
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <T>This App is not installed on the connected computer.</T>
        </div>
      </SidebarInset>
    );
  }

  const detail = detailResult.value;
  const previousSnapshots = detail.snapshots.filter((snap) => !snap.active);

  async function handleCheckUpdates() {
    if (busy) return;
    setBusy(true);
    try {
      const preview = await api.checkUpdate();
      if (preview.alreadyInstalled?.isSameVersion || preview.alreadyInstalled?.isDowngrade) {
        toastManager.add({
          type: "info",
          title: gt`${detail.name} is already up to date (v${detail.version})`,
        });
      } else {
        api.onOpenUpdateConfirmation(detail.packageId, preview.version);
      }
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not check for updates`,
        description: errorMessage(cause, gt`Could not load this App release.`),
      });
    }
    setBusy(false);
  }

  async function handleTogglePin() {
    if (busy) return;
    setBusy(true);
    try {
      await api.pin(!detail.pinned);
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update sidebar pin` });
    }
    setBusy(false);
  }

  async function handleRollback(snapshotId: InstalledAppSnapshotId, version: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.rollback(snapshotId);
      toastManager.add({ type: "success", title: gt`Switched ${detail.name} to v${version}` });
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not roll back version`,
        description: errorMessage(cause, gt`Could not load this App release.`),
      });
    }
    setBusy(false);
  }

  async function handleConfirmUninstall() {
    if (busy) return;
    setBusy(true);
    try {
      await api.uninstall();
      setUninstallOpen(false);
      toastManager.add({
        type: "success",
        title: gt`Uninstalled ${detail.name}`,
        description: gt`Your Space data and retention rules were kept.`,
      });
      api.onUninstalled();
    } catch {
      toastManager.add({ type: "error", title: gt`Could not uninstall ${detail.name}` });
    }
    setBusy(false);
  }

  const useBrowserShell = Boolean(
    detail.manifest.browser && typeof window !== "undefined" && window.desktopBridge?.appBrowser,
  );
  const unifiedHeader =
    useBrowserShell &&
    detail.packageId === X_APP_SOURCE.packageId &&
    detail.manifest.browser?.origin === "https://x.com";
  const actionsMenu = active && (
    <Menu>
      <MenuTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`App actions`}
            className="[-webkit-app-region:no-drag]"
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup align="end">
        {unifiedHeader ? (
          <>
            <MenuItem onClick={() => void navigate({ to: "/apps" })}>
              <ChevronLeftIcon className="size-4" />
              <T>Apps</T>
              <span className="ms-auto ps-4 font-mono text-xs text-muted-foreground">
                v{detail.version}
              </span>
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        <MenuItem onClick={() => void handleTogglePin()}>
          {detail.pinned ? <PinOffIcon className="size-4" /> : <PinIcon className="size-4" />}
          {detail.pinned ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
        </MenuItem>
        <MenuItem onClick={() => void handleCheckUpdates()}>
          <RefreshCwIcon className="size-4" />
          <T>Check for updates</T>
        </MenuItem>
        <MenuItem
          onClick={() =>
            void navigate({
              to: "/apps/space/data/$dataId",
              params: { dataId: detail.dataId },
              search:
                resolvedEnvironmentId && resolvedEnvironmentId !== primaryEnvironmentId
                  ? { environmentId: resolvedEnvironmentId }
                  : {},
            })
          }
        >
          <DatabaseIcon className="size-4" />
          <T>Open data in Space</T>
        </MenuItem>
        {previousSnapshots.length > 0 ? (
          <>
            <MenuSeparator />
            {previousSnapshots.map((snap) => (
              <MenuItem
                key={snap.snapshotId}
                onClick={() => void handleRollback(snap.snapshotId, snap.version)}
              >
                <HistoryIcon className="size-4" />
                <T>
                  Roll back to v<Var>{snap.version}</Var>
                </T>
              </MenuItem>
            ))}
          </>
        ) : null}
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={() => setUninstallOpen(true)}>
          <Trash2Icon className="size-4" />
          <T>Uninstall App</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );

  const uninstallDialog = (
    <AlertDialog open={uninstallOpen} onOpenChange={setUninstallOpen}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <T>
              Uninstall <Var>{detail.name}</Var>?
            </T>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              Uninstalling removes local App files and revokes this App's website access. Your saved
              Space dataset, hidden table settings, and retention rules stay intact, and your
              built-in browser sign-in is not signed out.
            </T>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" disabled={busy} />}>
            <T>Cancel</T>
          </AlertDialogClose>
          <Button
            type="button"
            variant="destructive-outline"
            disabled={busy}
            onClick={() => void handleConfirmUninstall()}
          >
            {busy ? <Spinner className="size-4" /> : null}
            <T>Uninstall</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );

  if (detail.dataUnavailable) {
    return (
      <SidebarInset data-installed-app-data-unavailable="">
        <WorkspacePageHeader electron={isDesktop} className="border-b border-border/60">
          <Link
            to="/apps"
            className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
            <T>Apps</T>
          </Link>
          <AppIcon icon={detail.icon} />
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{detail.name}</h1>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
            v{detail.version}
          </span>
          {actionsMenu}
        </WorkspacePageHeader>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md space-y-4 rounded-xl border border-border bg-card p-6 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
              <DatabaseIcon className="size-5" />
            </span>
            <div className="space-y-1">
              <h2 className="text-base font-semibold">
                <T>Dataset deleted</T>
              </h2>
              <p className="text-sm text-muted-foreground">
                <T>
                  This App's Space dataset was deleted. Reconnect another dataset or create a new
                  empty dataset to resume using <Var>{detail.name}</Var>.
                </T>
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => api.onOpenUpdateConfirmation(detail.packageId, detail.version)}
              >
                <T>Choose replacement dataset</T>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive-outline"
                onClick={() => setUninstallOpen(true)}
              >
                <T>Uninstall App</T>
              </Button>
            </div>
          </div>
        </main>
        {uninstallDialog}
      </SidebarInset>
    );
  }

  // D-40 Non-desktop safety boundary: Web and Mobile NEVER execute external installed-package code.
  // They display the dataset through Bottega's built-in Space viewer instead.
  if (!isDesktop) {
    return (
      <SidebarInset data-installed-app-non-desktop="">
        <WorkspacePageHeader electron={false} className="border-b border-border/60">
          <Link
            to="/apps"
            className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
            <T>Apps</T>
          </Link>
          <AppIcon icon={detail.icon} />
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{detail.name}</h1>
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
            v{detail.version}
          </span>
          {actionsMenu}
        </WorkspacePageHeader>
        <div
          role="note"
          data-non-desktop-readonly-notice=""
          className="border-b border-border/70 bg-muted/40 px-4 py-2 text-xs text-muted-foreground"
        >
          <T>
            Showing saved data in Bottega's built-in Space viewer. Interactive browsing and
            recording for installed Apps run only in Bottega Desktop.
          </T>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <SpaceAppDataPage
            dataId={detail.dataId}
            environmentId={resolvedEnvironmentId ?? undefined}
            fromSpace={false}
          />
        </div>
        {uninstallDialog}
      </SidebarInset>
    );
  }

  // Desktop runner: mounts strict-sandbox AppFrame (with host-bound isolated appData dbTarget)
  // inside AppBrowserShell when the manifest declares browser capabilities.
  const frameApp = toFrameAppDetail(detail);
  const dbTarget = resolvedEnvironmentId
    ? ({
        kind: "appData",
        environmentId: resolvedEnvironmentId,
        dataId: detail.dataId,
      } as const)
    : undefined;

  const renderFrame = (
    browserProps?: Pick<Parameters<typeof AppFrame>[0], "browserBridge" | "browserBridgeHandleRef">,
  ) =>
    resolvedEnvironmentId ? (
      <AppFrame
        active={active}
        app={frameApp}
        environmentId={resolvedEnvironmentId}
        surface="page"
        reloadKey={`installed:${resolvedEnvironmentId}:${detail.installationId}:${detail.snapshotId}`}
        dbTarget={dbTarget}
        browserBridge={browserProps?.browserBridge}
        browserBridgeHandleRef={browserProps?.browserBridgeHandleRef}
        renewAccess={async (assetMount) => {
          const renewed = await api.renewAccess(assetMount);
          return renewed ? toFrameAppDetail(renewed) : undefined;
        }}
      />
    ) : null;

  if (!resolvedEnvironmentId) return null;
  const appFrame = useBrowserShell ? null : renderFrame();
  return (
    <SidebarInset data-installed-app-desktop="">
      <StandaloneApp
        embedded={useBrowserShell}
        app={frameApp}
        environmentId={resolvedEnvironmentId}
        frame={appFrame}
      >
        {!unifiedHeader && (
          <WorkspacePageHeader electron={isDesktop} className="border-b border-border/60">
            <Link
              to="/apps"
              className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ChevronLeftIcon className="size-4" />
              <T>Apps</T>
            </Link>
            <AppIcon icon={detail.icon} />
            <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{detail.name}</h1>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
              v{detail.version}
            </span>
            {actionsMenu}
            <AppPaneToggle />
          </WorkspacePageHeader>
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-row">
          {useBrowserShell && detail.manifest.browser && resolvedEnvironmentId ? (
            <AppBrowserShell
              key={JSON.stringify([resolvedEnvironmentId, detail.installationId, documentKey])}
              active={active}
              workspaceActions={unifiedHeader ? actionsMenu : undefined}
              app={frameApp}
              manifest={detail.manifest.browser}
              environmentId={resolvedEnvironmentId}
              frame={renderFrame()}
              renderAppFrame={renderFrame}
            />
          ) : (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">{appFrame}</div>
          )}
        </div>
      </StandaloneApp>
      {active && uninstallDialog}
    </SidebarInset>
  );
}
