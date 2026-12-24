/**
 * [INPUT]: Project move store status, moved-out archive notices, origin deferred confirmation records, Base table lookups, environment connectivity/providers, and project settings groups.
 * [OUTPUT]: ProjectMoveHeaderStatusPill, ProjectMoveTargetNotices, ProjectMovedOutStaleView, ProjectMovedOutFolderDialog, and ProjectMoveSettingsRow.
 * [POS]: Shared non-blocking banners, pills, stale-link fallbacks (with stable tableId resolution), folder-reopen anti-dual-write dialog, and Settings entry row for project move.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableFromRoute,
  baseTableRoute,
  type MovedOutProjectNotice,
} from "@t3tools/contracts/bottega";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, MonitorUpIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsRow } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  classifyRecoveryKind,
  filterMovableProjects,
  isMoveInRecovery,
  projectMoveScopeKey,
} from "./projectMove.logic";
import { openProjectMoveForMember, resolveMemberEnvironmentLabel } from "./projectMoveMenu";
import {
  type ProjectMovedOutFolderRequest,
  useProjectMoveOrigin,
  useProjectMoveStatus,
  useProjectMoveStore,
  useProjectMovedOutNotice,
} from "./projectMoveStore";
import {
  useProjectMoveCommands,
  useProjectMoveEnvironmentsState,
  useProjectMoveOrigins,
} from "./useProjectMoveTargets";

export function useNavigateToMovedTarget() {
  const navigate = useNavigate();
  const { primaryEnvironmentId, connectedEnvironmentIds: connectedIds } =
    useProjectMoveEnvironmentsState();
  const connectRoute = isHidden("environments-page")
    ? ("/settings/access" as const)
    : ("/settings/connections" as const);

  return (
    targetEnvironmentId: EnvironmentId,
    targetProjectId: ProjectId,
    options?: { readonly appId?: string | undefined; readonly route?: string | undefined },
  ) => {
    if (!connectedIds.includes(targetEnvironmentId)) {
      void navigate({ to: connectRoute });
      return;
    }
    void navigate({
      to: "/apps/$projectId/$appId",
      params: {
        projectId: targetProjectId,
        appId: options?.appId ?? BOTTEGA_BASE_APP_ID,
      },
      search: {
        ...(targetEnvironmentId === primaryEnvironmentId
          ? {}
          : { environmentId: targetEnvironmentId }),
        ...(options?.route ? { route: options.route } : {}),
      },
    });
  };
}

export function useNavigateToSourceHistory() {
  const navigate = useNavigate();
  const shells = useQuietThreadShells();

  return (sourceEnvironmentId: EnvironmentId, sourceProjectId: ProjectId) => {
    const projectThreads = shells
      .filter(
        (shell) =>
          shell.environmentId === sourceEnvironmentId &&
          shell.projectId === sourceProjectId &&
          shell.deletedAt === null,
      )
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latest = projectThreads[0];
    if (latest) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams({
          environmentId: sourceEnvironmentId,
          threadId: latest.id,
        }),
      });
      return;
    }
    void navigate({ to: "/settings/archived" });
  };
}

/**
 * Quiet header status pill for Base/App surfaces during transfer or recovery lock.
 * Clicking reopens the bottom-right recovery toast or live progress dialog without blocking the table.
 */
export function ProjectMoveHeaderStatusPill({
  environmentId,
  projectId,
  workspaceRoot = "",
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly workspaceRoot?: string | undefined;
}) {
  const gt = useGT();
  const activeMove = useProjectMoveStatus(environmentId, projectId);
  const movedOut = useProjectMovedOutNotice(environmentId, projectId);
  const reopenRecoveryToast = useProjectMoveStore((state) => state.reopenRecoveryToast);
  const openDialog = useProjectMoveStore((state) => state.openDialog);
  const navigateToTarget = useNavigateToMovedTarget();

  if (activeMove) {
    const scopeKey = projectMoveScopeKey(environmentId, projectId);
    const recoveryKind = classifyRecoveryKind(activeMove);
    const inRecovery = isMoveInRecovery(activeMove);

    const pillLabel =
      recoveryKind === "revoked"
        ? gt`Read-only · disconnected`
        : recoveryKind === "cancelling"
          ? gt`Read-only · cancelling`
          : recoveryKind === "unknown"
            ? gt`Read-only · verifying`
            : gt`Moving…`;

    const dotClass =
      recoveryKind === "revoked" ? "bg-destructive" : inRecovery ? "bg-warning" : "bg-info";

    return (
      <button
        type="button"
        data-project-move-status-pill={recoveryKind ?? activeMove.phase}
        onClick={() => {
          if (inRecovery) {
            reopenRecoveryToast(scopeKey);
          } else {
            openDialog({
              sourceEnvironmentId: environmentId,
              projectId,
              projectTitle: activeMove.projectTitle,
              workspaceRoot,
              initialMode: "progress",
            });
          }
        }}
        className="inline-flex h-6.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 text-xs text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:text-foreground"
      >
        <span className={cn("size-1.5 rounded-full", dotClass)} aria-hidden />
        <span>{pillLabel}</span>
      </button>
    );
  }

  if (movedOut) {
    return (
      <button
        type="button"
        data-project-move-status-pill="moved_out"
        onClick={() => navigateToTarget(movedOut.targetEnvironmentId, movedOut.targetProjectId)}
        className="inline-flex h-6.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 text-xs text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:text-foreground"
      >
        <span className="size-1.5 rounded-full bg-success" aria-hidden />
        <span>{gt`Moved to ${{ target: movedOut.targetLabel }}`}</span>
      </button>
    );
  }

  return null;
}

/**
 * Restrained first-open strips shown on a target computer after a project lands:
 * 1) Deferred confirmation reminder for `.mcp.json`, disabled scripts, and auto-pull.
 * 2) Gentle hint when the target computer does not have a configured agent yet.
 */
export function ProjectMoveTargetNotices({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const origin = useProjectMoveOrigin(environmentId, projectId);
  const scopeKey = projectMoveScopeKey(environmentId, projectId);
  const dismissed = useProjectMoveStore((state) => Boolean(state.dismissedDeferredKeys[scopeKey]));
  const dismissDeferredNotice = useProjectMoveStore((state) => state.dismissDeferredNotice);
  const { environments } = useProjectMoveEnvironmentsState();
  const providersByEnvironment = useEnvironmentProviders();
  const targetEnv = environments.find((env) => env.environmentId === environmentId);
  const shouldRefreshOrigins =
    !dismissed &&
    origin === null &&
    targetEnv?.connection.phase === "connected" &&
    targetEnv.serverConfig?.environment.capabilities.projectMove === true;
  const refreshedOrigins = useProjectMoveOrigins(shouldRefreshOrigins ? environmentId : null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes target origin records on first open even on a pre-connected receiving client
  useEffect(() => {
    if (!refreshedOrigins) return;
    useProjectMoveStore.getState().setOriginsForEnvironment(environmentId, refreshedOrigins);
  }, [environmentId, refreshedOrigins]);

  if (!origin || dismissed) return null;

  const targetLabel = targetEnv?.label ?? environmentId;
  const deferred = origin.deferredConfirmation;
  const hasDeferredConfig = Boolean(
    deferred &&
    (deferred.sharedAgentConfigPaths.length > 0 ||
      deferred.disabledScripts.length > 0 ||
      deferred.hadAutoPull),
  );
  const providers = providersByEnvironment.get(environmentId);
  const noAgentOnTarget =
    providers !== undefined &&
    !providers.some(
      (provider) =>
        provider.enabled &&
        provider.installed &&
        provider.status !== "error" &&
        provider.auth?.status === "authenticated",
    );

  if (!hasDeferredConfig && !noAgentOnTarget) return null;

  const sharedPathsSummary =
    deferred && deferred.sharedAgentConfigPaths.length > 0
      ? deferred.sharedAgentConfigPaths.join(", ")
      : null;

  return (
    <div
      data-project-move-target-notices=""
      className="flex flex-col gap-1.5 border-b border-border bg-sidebar/70 px-4 py-2 text-xs text-muted-foreground"
    >
      {hasDeferredConfig ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0">
            <strong className="font-medium text-foreground">
              <T>Shared config & scripts off</T>
            </strong>
            {" · "}
            {sharedPathsSummary
              ? gt`${{ paths: sharedPathsSummary }}, scripts, and auto-pull stay off until approved on ${{ target: targetLabel }}.`
              : gt`Project scripts and auto-pull stay off until approved on ${{ target: targetLabel }}.`}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="xs"
              variant="outline"
              onClick={() => void navigate({ to: "/settings/projects" })}
            >
              <T>Review</T>
            </Button>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Dismiss notice`}
              onClick={() => dismissDeferredNotice(environmentId, projectId)}
            >
              <XIcon className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      {noAgentOnTarget ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2",
            hasDeferredConfig && "border-t border-border pt-1.5",
          )}
        >
          <span className="min-w-0">
            <strong className="font-medium text-foreground">
              {gt`No agent set up on ${{ target: targetLabel }}`}
            </strong>
            {" · "}
            <T>You can edit Base tables and use Apps manually right away.</T>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="xs"
              variant="outline"
              onClick={() => void navigate({ to: "/settings/providers" })}
            >
              <T>Set up</T>
            </Button>
            {!hasDeferredConfig ? (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Dismiss notice`}
                onClick={() => dismissDeferredNotice(environmentId, projectId)}
              >
                <XIcon className="size-3.5" aria-hidden />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Stale tab / old link view shown on the source computer after a project has moved out.
 * For Base table tabs, resolves the destination table by stable `tableId` instead of forwarding
 * a name-based route blindly (falling back to the destination table list if unavailable).
 */
export function ProjectMovedOutStaleView({
  sourceEnvironmentId,
  notice,
  projectTitle,
  appId,
  route,
  sourceTableId,
}: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly notice: MovedOutProjectNotice;
  readonly projectTitle?: string | undefined;
  readonly appId?: string | undefined;
  readonly route?: string | undefined;
  readonly sourceTableId?: string | undefined;
}) {
  const gt = useGT();
  const { environments, connectedEnvironmentIds: connectedIds } = useProjectMoveEnvironmentsState();
  const { listTables: listTargetTables } = useProjectMoveCommands();
  const [openingTarget, setOpeningTarget] = useState(false);

  const sourceLabel =
    environments.find((env) => env.environmentId === sourceEnvironmentId)?.label ??
    sourceEnvironmentId;
  const displayName =
    projectTitle || notice.workspaceRoot.split("/").filter(Boolean).at(-1) || gt`This project`;
  const navigateToTarget = useNavigateToMovedTarget();
  const navigateToHistory = useNavigateToSourceHistory();

  const handleOpenTarget = async () => {
    if (openingTarget) return;
    const isBaseTableTab =
      appId === BOTTEGA_BASE_APP_ID &&
      route !== undefined &&
      baseTableFromRoute(route) !== undefined;
    if (!isBaseTableTab) {
      navigateToTarget(notice.targetEnvironmentId, notice.targetProjectId, { appId, route });
      return;
    }
    if (!connectedIds.includes(notice.targetEnvironmentId) || !sourceTableId) {
      // Never forward a stale name-based Base table route without verified tableId identity.
      navigateToTarget(notice.targetEnvironmentId, notice.targetProjectId, {
        appId: BOTTEGA_BASE_APP_ID,
      });
      return;
    }
    setOpeningTarget(true);
    const result = await listTargetTables({
      environmentId: notice.targetEnvironmentId,
      input: { projectId: notice.targetProjectId },
    }).finally(() => setOpeningTarget(false));
    const matched =
      result._tag === "Success"
        ? result.value.find((entry) => entry.tableId?.trim() === sourceTableId)
        : undefined;
    navigateToTarget(notice.targetEnvironmentId, notice.targetProjectId, {
      appId: BOTTEGA_BASE_APP_ID,
      ...(matched ? { route: baseTableRoute(matched.name) } : {}),
    });
  };

  return (
    <div
      data-project-moved-out-stale=""
      className="flex min-h-0 flex-1 items-center justify-center p-8"
    >
      <div className="flex w-full max-w-md flex-col items-start gap-3">
        <h2 className="text-lg font-semibold text-foreground">
          {gt`"${{ project: displayName }}" moved to ${{ target: notice.targetLabel }}`}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {gt`This is an old tab or link from ${{ source: sourceLabel }}. Editing is disabled here to prevent conflicts.`}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={openingTarget} onClick={() => void handleOpenTarget()}>
            {gt`Open on ${{ target: notice.targetLabel }}`}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateToHistory(sourceEnvironmentId, notice.projectId)}
          >
            {gt`Read ${{ source: sourceLabel }} history`}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Anti-dual-write dialog shown when the user tries to re-open a moved-out folder on the source computer.
 */
export function ProjectMovedOutFolderDialog({
  request,
  onClose,
}: {
  readonly request: ProjectMovedOutFolderRequest;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const navigateToTarget = useNavigateToMovedTarget();
  const navigateToHistory = useNavigateToSourceHistory();
  const { notice, sourceEnvironmentId, sourceLabel } = request;
  const folderName = notice.workspaceRoot.split("/").filter(Boolean).at(-1) || gt`This project`;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-[492px]" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {gt`This folder already moved to ${{ target: notice.targetLabel }}`}
          </DialogTitle>
          <DialogDescription>
            <span className="font-mono text-xs">
              {sourceLabel} · {notice.workspaceRoot}
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {gt`"${{ project: folderName }}" moved to ${{ target: notice.targetLabel }}. To prevent conflicting edits on two computers, it cannot re-open as writable on ${{ source: sourceLabel }}.`}
          </p>
          <p className="border-t border-border pt-2.5 text-xs leading-relaxed text-muted-foreground">
            <T>
              Original disk files remain untouched until you decide to remove them after confirming
              everything works on the new computer.
            </T>
          </p>
        </DialogPanel>
        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onClose();
              navigateToHistory(sourceEnvironmentId, notice.projectId);
            }}
          >
            <T>Read history</T>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              onClose();
              navigateToTarget(notice.targetEnvironmentId, notice.targetProjectId);
            }}
          >
            {gt`Open on ${{ target: notice.targetLabel }}`}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/**
 * Standalone Settings row inside ProjectSettingsPanel for Entry #5.
 * Strictly hidden for scratch ("No project / Personal") projects.
 */
export function ProjectMoveSettingsRow({
  group,
}: {
  readonly group: Pick<SidebarProjectSnapshot, "memberProjects" | "displayName">;
}) {
  const gt = useGT();
  const { environments } = useProjectMoveEnvironmentsState();
  const environmentLabelById = new Map(
    environments.map((env) => [env.environmentId, env.label] as const),
  );
  const movableMembers = filterMovableProjects(group.memberProjects);
  const activeMovesByKey = useProjectMoveStore((state) => state.activeMovesByKey);

  if (movableMembers.length === 0) return null;

  const firstMember = movableMembers[0]!;
  const sourceLabel = resolveMemberEnvironmentLabel(firstMember, environmentLabelById);
  const anyActive = movableMembers.some(
    (member) => projectMoveScopeKey(member.environmentId, member.id) in activeMovesByKey,
  );

  return (
    <SettingsRow
      title={gt`Move to another computer`}
      description={
        movableMembers.length === 1
          ? gt`Move Base tables, attachments, Apps, artifacts, and files to another online computer. Past threads stay read-only on ${{ source: sourceLabel }}.`
          : gt`Move Base tables, attachments, Apps, artifacts, and files from one computer to another online computer. Past threads stay read-only on the original computer.`
      }
      control={
        movableMembers.length === 1 ? (
          <Button
            size="sm"
            variant="outline"
            type="button"
            onClick={() => openProjectMoveForMember(firstMember)}
          >
            <MonitorUpIcon className="size-3.5" aria-hidden />
            {anyActive ? <T>View move progress</T> : <T>Move to another computer</T>}
          </Button>
        ) : (
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm" variant="outline" type="button">
                  <MonitorUpIcon className="size-3.5" aria-hidden />
                  <T>Move to another computer</T>
                  <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
                </Button>
              }
            />
            <MenuPopup align="end" className="w-72">
              <MenuGroup>
                <MenuGroupLabel>
                  <T>Choose which computer to move from</T>
                </MenuGroupLabel>
                {movableMembers.map((member) => {
                  const envLabel = resolveMemberEnvironmentLabel(member, environmentLabelById);
                  return (
                    <MenuItem
                      key={`${member.environmentId}:${member.id}`}
                      onClick={() => openProjectMoveForMember(member)}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
                        <span className="text-sm font-medium text-foreground">
                          {envLabel} · {member.title}
                        </span>
                        <span className="w-full truncate font-mono text-xs text-muted-foreground">
                          {member.workspaceRoot}
                        </span>
                      </div>
                    </MenuItem>
                  );
                })}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        )
      }
    />
  );
}
