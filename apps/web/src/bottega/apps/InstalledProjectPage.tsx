/**
 * [INPUT]: An environment, installation and opaque project binding from the desktop route.
 * [OUTPUT]: Host project selection, approval prompts, and an isolated renewable project App document.
 * [POS]: Desktop-only sibling of the installed Space dataset viewer.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import { Link } from "@tanstack/react-router";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_RUNTIME_VERSION,
  type AppDetail,
  type InstalledAppId,
  type InstalledProjectPage as Page,
  type InstalledProjectOpen,
  type ProjectFileAccess,
  type InstalledProjectSummary,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T } from "gt-react";
import { InstalledProjectManager } from "./InstalledProjectManager";
import { ChevronLeftIcon, FolderOpenIcon } from "lucide-react";
import { useContext, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { SidebarInset } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { isElectron } from "~/env";
import { AppFrame } from "./AppFrame";
import { AppIcon } from "./AppIcon";
import { StandaloneApp, AppPaneToggle } from "./AppPane";
import { resolveEmbedOrigin } from "./appNavigation.logic";
import {
  installedAppsList,
  installedAppsOpenProject,
  installedAppsChangeProject,
  getProjectFileAccess,
  runAppCommand,
} from "./appRpc";
import { WorkspaceGate, FileSettings, ViewOnly } from "./WorkspaceAccess";
import { appWindowPath } from "./routes/appWindowPath";
import { installedProjectKey } from "./routes/installedProject";
import { AppActionsMenu, useOpenAppBeside } from "./appNavigation";
import { MenuItem } from "~/components/ui/menu";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
} from "~/components/ui/dialog";
import { SettingsIcon, PanelRightOpenIcon, ExternalLinkIcon } from "lucide-react";
import { useEnvironmentConnection } from "~/state/presentation";
import { environmentSession, useEnvironmentScopeDenied } from "~/state/session";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";

type RouteProps = {
  readonly environmentId: EnvironmentId | undefined;
  readonly installationId: InstalledAppId;
  readonly bindingId: string;
};
const loading = (
  <div className="grid flex-1 place-items-center">
    <Spinner />
  </div>
);
const unavailable = (
  <p className="m-auto p-6 text-sm text-muted-foreground">
    <T>This App is not installed on the connected computer.</T>
  </p>
);
export function InstalledProjectPage(props: RouteProps) {
  return (
    <SidebarInset>
      <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
        <Link
          to="/apps"
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
        >
          <ChevronLeftIcon className="size-4" />
          <T>Apps</T>
        </Link>
      </WorkspacePageHeader>
      <InstalledProjectSurface {...props} surface="page" />
    </SidebarInset>
  );
}
type SurfaceProps = RouteProps & {
  surface: "page" | "window" | "panel";
  projectId?: ProjectId;
  active?: boolean;
};
export function InstalledProjectSurface(props: SurfaceProps) {
  if (!isElectron)
    return (
      <p className="m-auto text-sm text-muted-foreground">
        <T>Desktop only</T>
      </p>
    );
  if (!props.environmentId) return unavailable;
  return (
    <ProjectBinding
      {...props}
      environmentId={props.environmentId}
      key={JSON.stringify([props.environmentId, props.installationId, props.bindingId])}
    />
  );
}
function frame(page: Page, projectName: string): AppDetail {
  const { manifest, projectId, entryUrl, accessExpiresAt, snapshotId, desktopChannel } = page;
  return {
    activationId: page.activationId,
    hasProjectFiles: true,
    projectId,
    projectName,
    appId: manifest.id,
    name: manifest.name,
    description: manifest.description,
    manifest,
    icon: manifest.icon ?? "file",
    version: manifest.version,
    pinned: false,
    builtIn: false,
    entryUrl,
    fileUrlPrefix: entryUrl.slice(0, entryUrl.lastIndexOf("/") + 1),
    accessExpiresAt,
    snapshotId,
    ...(desktopChannel ? { desktopChannel } : {}),
    runtimeVersion: APP_RUNTIME_VERSION,
  };
}
function ProjectBinding({
  environmentId,
  installationId,
  bindingId,
  projectId: expected,
  surface,
  active,
}: SurfaceProps & { environmentId: EnvironmentId }) {
  const registry = useContext(RegistryContext);
  const canRead = useAtomValue(getProjectFileAccess.permissionAtom(environmentId));
  const denied = useEnvironmentScopeDenied(environmentId, AuthFilesystemReadScope);
  const catalog = useAtomValue(installedAppsList({ environmentId, input: {} }));
  const { connection } = useEnvironmentConnection(environmentId);
  const offline = !!connection && connection.phase !== "connected";
  const [previous, setPrevious] = useState<InstalledProjectSummary>();
  const listed = AsyncResult.isSuccess(catalog)
    ? catalog.value.projectApps?.find((item) => item.installationId === installationId)
    : undefined;
  const verified = !offline && canRead && AsyncResult.isSuccess(catalog);
  if (verified && previous !== listed) setPrevious(listed);
  if (denied && !offline)
    return (
      <div role="alert" className="m-auto space-y-3 p-4 text-sm">
        <p>
          <T>This device cannot read project files.</T>
        </p>
        <Button
          variant="outline"
          onClick={() => registry.refresh(environmentSession.sessionStateAtom(environmentId))}
        >
          <T>Check access again</T>
        </Button>
      </div>
    );
  const app = verified ? listed : (previous ?? listed);
  if (!app && AsyncResult.isInitial(catalog)) return loading;
  const binding = app?.bindings.find((item) => item.bindingId === bindingId);
  if (!app || !binding || (expected && binding.projectId !== expected)) return unavailable;
  const { projectName, projectId } = binding;
  const owner = { kind: "installedProject" as const, installationId, bindingId, projectId };
  const embedOrigin = resolveEmbedOrigin();
  function reference({
    activationId,
    snapshotId,
  }: Pick<InstalledProjectOpen, "activationId" | "snapshotId">): InstalledProjectOpen {
    return {
      installationId,
      bindingId,
      projectId,
      activationId,
      snapshotId,
      ...(embedOrigin ? { embedOrigin } : {}),
    };
  }
  async function open(ref: InstalledProjectOpen, renewAssetMount?: string) {
    const page = await runAppCommand(registry, installedAppsOpenProject, {
      environmentId,
      input: { ...ref, ...(renewAssetMount ? { renewAssetMount } : {}) },
    });
    if (
      !page.desktopChannel ||
      page.activationId !== ref.activationId ||
      page.snapshotId !== ref.snapshotId ||
      page.projectId !== projectId ||
      page.bindingId !== bindingId ||
      page.installationId !== installationId ||
      page.manifest.id !== app?.packageId
    )
      return;
    return { detail: frame(page, projectName), storage: page.storage };
  }
  return (
    <WorkspaceGate
      key={projectId}
      name={app.name}
      projectName={projectName}
      environmentId={environmentId}
      owner={owner}
      load={(access: ProjectFileAccess) => open(reference(access.version))}
    >
      {({ detail, storage }, workspace) => {
        const ref = reference({
          snapshotId: detail.snapshotId,
          activationId: detail.activationId!,
        });
        const canWrite = workspace.access.write.length > 0;
        const appFrame = (
          <AppFrame
            app={detail}
            environmentId={environmentId}
            surface={surface}
            active={active ?? true}
            workspace={workspace}
            reloadKey={ref.activationId}
            dbTarget={{ kind: "installedProject", ref, projectId, canWrite, storage: storage! }}
            renewAccess={async (mount) => (await open(ref, mount))?.detail}
          />
        );
        return (
          <>
            <StandaloneApp
              embedded={surface === "panel"}
              app={detail}
              environmentId={environmentId}
              frame={appFrame}
              projectBound
            >
              {surface === "window" ? <title>{detail.name}</title> : null}
              <div className="flex min-w-0 items-center gap-2 border-b px-3 py-1.5 text-sm">
                <AppIcon icon={app.icon} />
                <h1 className="truncate font-medium" dir="auto">
                  {detail.name}
                </h1>
                {!canWrite ? <ViewOnly compact={surface === "panel"} /> : null}
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" dir="auto">
                  {projectName}
                </span>
                <ProjectMenu
                  app={app}
                  binding={binding}
                  environmentId={environmentId}
                  surface={surface}
                  disabled={workspace.paused}
                />
                {surface !== "panel" && <AppPaneToggle />}
              </div>
              {appFrame}
            </StandaloneApp>
          </>
        );
      }}
    </WorkspaceGate>
  );
}

function ProjectMenu({
  app,
  binding,
  environmentId,
  surface,
  disabled,
}: {
  app: InstalledProjectSummary;
  binding: InstalledProjectSummary["bindings"][number];
  environmentId: EnvironmentId;
  surface: SurfaceProps["surface"];
  disabled: boolean;
}) {
  const registry = useContext(RegistryContext);
  const primary = useAtomValue(primaryEnvironmentIdAtom);
  const [dialog, setDialog] = useState<"projects" | "settings" | "confirm" | "busy" | "error">();
  const { projectId, bindingId, projectName } = binding;
  const { installationId, snapshotId, name } = app;
  const item = { projectId, appId: installedProjectKey(installationId, bindingId), name };
  const beside = useOpenAppBeside(item, environmentId);
  async function unlink() {
    setDialog("busy");
    try {
      await runAppCommand(registry, installedAppsChangeProject, {
        environmentId,
        input: { action: "unbind", installationId, snapshotId, bindingId },
      });
      registry.refresh(installedAppsList({ environmentId, input: {} }));
      setDialog(undefined);
    } catch {
      setDialog("error");
    }
  }
  return (
    <>
      <AppActionsMenu name={name} compact={surface === "panel"}>
        <MenuItem disabled={disabled} onClick={() => setDialog("projects")}>
          <FolderOpenIcon />
          <T>Choose a project</T>
        </MenuItem>
        <MenuItem disabled={disabled} onClick={() => setDialog("settings")}>
          <SettingsIcon />
          <T>App settings</T>
        </MenuItem>
        {surface === "page" ? (
          <MenuItem onClick={() => void beside()}>
            <PanelRightOpenIcon />
            <T>Open beside chat</T>
          </MenuItem>
        ) : null}
        {surface !== "window" ? (
          <MenuItem
            onClick={() =>
              window.open(
                appWindowPath(item, environmentId === primary ? undefined : environmentId),
                "_blank",
                "popup,noopener,width=900,height=720",
              )
            }
          >
            <ExternalLinkIcon />
            <T>Open in new window</T>
          </MenuItem>
        ) : null}
      </AppActionsMenu>
      {dialog === "projects" ? (
        <InstalledProjectManager
          app={app}
          environmentId={environmentId}
          currentBindingId={bindingId}
          onClose={() => setDialog(undefined)}
          onChange={() => registry.refresh(installedAppsList({ environmentId, input: {} }))}
        />
      ) : null}
      <Dialog
        open={!!dialog && dialog !== "projects"}
        onOpenChange={(open) => {
          if (!open && dialog !== "busy") setDialog(undefined);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {dialog === "settings" ? <T>App settings</T> : <T>Unlink this project?</T>}
            </DialogTitle>
            <DialogDescription>
              {name} · {projectName}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-4 text-sm">
              {dialog === "settings" ? (
                <>
                  <FileSettings
                    environmentId={environmentId}
                    owner={{ kind: "installedProject", projectId, installationId, bindingId }}
                  />
                  {app.canManage ? (
                    <div className="space-y-2 border-t pt-4">
                      <p className="text-xs text-muted-foreground">
                        <T>
                          Unlinking removes read access and this project’s App entry. Files and
                          drafts stay in the project.
                        </T>
                      </p>
                      <Button variant="outline" onClick={() => setDialog("confirm")}>
                        <T>Unlink</T>
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <p>
                    <T>
                      Unlinking removes read access and this project’s App entry. Files and drafts
                      stay in the project.
                    </T>
                  </p>
                  {dialog === "error" ? (
                    <p role="alert">
                      <T>Could not update this App.</T>
                    </p>
                  ) : null}
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
                      disabled={dialog === "busy"}
                      onClick={() => setDialog("settings")}
                    >
                      <T>Cancel</T>
                    </Button>
                    <Button disabled={dialog === "busy"} onClick={() => void unlink()}>
                      <T>Unlink</T>
                    </Button>
                  </div>
                </>
              )}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
