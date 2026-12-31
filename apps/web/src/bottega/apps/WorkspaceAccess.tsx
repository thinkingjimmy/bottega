/**
 * [INPUT]: Host-owned App identity, active environment and effective directory rules.
 * [OUTPUT]: Native consent, shared write limits, settings, view-only indicators and a version-pinned document gate.
 * [POS]: Shared by published project Apps and desktop project installations.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDetail,
  ProjectFileRef,
  ProjectFileAccess,
  ProjectFileDecision,
  ProjectFileGrant,
  ProjectFileAccessResult,
  ProjectWriteLimit,
  ProjectDirectoryRule,
} from "@t3tools/contracts/bottega";
import { T, useGT } from "gt-react";
import { AppAiModelChoice } from "./authoring/AppAiModelChoice";
import { EyeIcon, FilePenLineIcon, FolderIcon, ImagePlusIcon } from "lucide-react";
import { type ReactNode, useState, useContext, useRef, useEffect, useEffectEvent } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { environmentCatalog } from "~/connection/catalog";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { useEnvironmentConnection } from "~/state/presentation";
import {
  environmentSession,
  useEnvironmentScopeDenied,
  useEnvironmentSessionId,
} from "~/state/session";
import {
  appChanges,
  installedAppsChanges,
  getProjectFileAccess,
  setProjectFileAccess,
  runAppCommand,
} from "./appRpc";

type Target = { environmentId: EnvironmentId; owner: ProjectFileRef };
export type WorkspaceFrame = {
  access: ProjectFileAccess;
  paused: boolean;
  recheck: () => void;
};
export function ViewOnly({ compact = false }: { compact?: boolean }) {
  const gt = useGT();
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
      aria-label={gt`View only`}
      role="img"
    >
      <EyeIcon className="size-3.5" aria-hidden />
      <span className={compact ? "sr-only" : undefined}>
        <T>View only</T>
      </span>
    </span>
  );
}
export function AccessRules({
  read,
  write,
}: {
  read: readonly ProjectDirectoryRule[];
  write: readonly ProjectDirectoryRule[];
}) {
  return (
    <dl className="space-y-1.5 text-xs">
      {(
        [
          ["read", read],
          ["write", write],
        ] as const
      ).map(([kind, rules]) =>
        rules.length ? (
          <div key={kind} className="flex items-start gap-3">
            <dt className="min-w-12 shrink-0 text-muted-foreground">
              {kind === "read" ? <T>Read</T> : <T>Write</T>}
            </dt>
            <dd className="min-w-0 space-y-1">
              {rules.map((rule) => (
                <div key={rule.directory} className="break-all">
                  {rule.effect === "exclude" ? (
                    <span className="me-1">
                      <T>Excluded</T>
                    </span>
                  ) : null}
                  {rule.directory === "." ? (
                    <T>Entire project folder</T>
                  ) : (
                    <code dir="ltr">{rule.directory}</code>
                  )}
                </div>
              ))}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

export function WriteLimits({
  limits,
  write,
  detailed = false,
}: {
  limits: readonly ProjectWriteLimit[];
  write: readonly ProjectDirectoryRule[];
  detailed?: boolean;
}) {
  if (!write.length) return null;
  return (
    <ul className={detailed ? "space-y-4" : "space-y-1 text-xs text-muted-foreground"}>
      {limits
        .filter((l) =>
          write.some(
            (rule) =>
              rule.effect === "include" &&
              (rule.directory === "." ||
                l.directory === "." ||
                rule.directory === l.directory ||
                rule.directory.startsWith(l.directory + "/") ||
                l.directory.startsWith(rule.directory + "/")),
          ),
        )
        .map((limit) => {
          const key = limit.operation + limit.directory;
          const text = limit.operation === "writeText";
          const label = text ? <T>Update existing text files</T> : <T>Create new images</T>;
          const details = (
            <>
              {limit.direct ? (
                <>
                  <T>Direct children only</T> ·{" "}
                </>
              ) : null}
              {limit.extensions.length ? (
                <>
                  <span dir="ltr">{limit.extensions.join(", ")}</span> ·{" "}
                </>
              ) : null}
              {limit.maxBytes / 1048576} MiB
            </>
          );
          if (detailed) {
            const Icon = text ? FilePenLineIcon : ImagePlusIcon;
            return (
              <li key={key} className="flex items-start gap-3">
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 space-y-0.5">
                  {label}
                  <div className="break-all text-xs text-muted-foreground">
                    {limit.directory === "." ? (
                      <T>Entire project folder</T>
                    ) : (
                      <code dir="ltr">{limit.directory}/</code>
                    )}
                  </div>
                  <p className="wrap-anywhere text-xs text-muted-foreground">{details}</p>
                </div>
              </li>
            );
          }
          return (
            <li key={key} className="break-words">
              {label}
              {limit.directory !== "." ? (
                <>
                  {" "}
                  ·{" "}
                  <code className="break-all" dir="ltr">
                    {limit.directory}
                  </code>
                </>
              ) : null}
              {" · "}
              {details}
            </li>
          );
        })}
    </ul>
  );
}

type State = {
  checkedSession?: string;
  access?: ProjectFileAccess;
  problem?: "unavailable" | "upgrade" | "offline";
  busy?: boolean;
  changed?: boolean;
};
function useWorkspaceAccess({ environmentId, owner }: Target) {
  const registry = useContext(RegistryContext);
  const session = useEnvironmentSessionId(environmentId);
  const address = useEnvironmentHttpBaseUrl(environmentId);
  const sessionGeneration = useAtomValue(environmentCatalog.sessionGenerationAtom(environmentId));
  const { connection } = useEnvironmentConnection(environmentId);
  const offline = !!connection && connection.phase !== "connected";
  const canRead = useAtomValue(getProjectFileAccess.permissionAtom(environmentId));
  const denied = useEnvironmentScopeDenied(environmentId, AuthFilesystemReadScope);
  const canManage = useAtomValue(setProjectFileAccess.permissionAtom(environmentId));
  const subscribe = useStableCallback((refresh: () => void) => {
    const target = { environmentId, input: {} };
    const ref = owner;
    return ref.kind === "project"
      ? registry.subscribe(appChanges(target), (result) => {
          if (result._tag !== "Success") return;
          const change = result.value;
          if (
            (change.reason === "registry" || change.reason === "permissions") &&
            (!change.projectId || change.projectId === ref.projectId) &&
            (!change.appId || change.appId === ref.appId)
          )
            refresh();
        })
      : registry.subscribe(installedAppsChanges(target), refresh);
  });
  return useFileAuthority(
    { environmentId, owner },
    {
      session: session && JSON.stringify([session, address]),
      sessionGeneration,
      offline,
      canRead,
      denied,
      canManage,
      subscribe,
      verify: () => registry.refresh(environmentSession.sessionStateAtom(environmentId)),
      get: () => runAppCommand(registry, getProjectFileAccess, { environmentId, input: owner }),
      set: (input) => runAppCommand(registry, setProjectFileAccess, { environmentId, input }),
    },
  );
}
export interface WorkspaceHost {
  session: string | null;
  sessionGeneration: number;
  offline: boolean;
  canRead: boolean;
  denied: boolean;
  canManage: boolean;
  verify: () => void;
  subscribe: (notify: () => void) => () => void;
  get: () => Promise<ProjectFileAccessResult>;
  set: (grant: ProjectFileGrant) => Promise<ProjectFileAccessResult>;
}
export function useFileAuthority({ environmentId, owner }: Target, host: WorkspaceHost) {
  const {
    session,
    sessionGeneration,
    offline,
    canRead,
    denied,
    canManage,
    subscribe: watch,
  } = host;
  const [state, setState] = useState<State>({});
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const changing = useRef(false);
  const key = JSON.stringify(owner);
  const identity = JSON.stringify([environmentId, key, session, sessionGeneration, canManage]);
  const refresh = useStableCallback(() => setAttempt((n) => n + 1));
  const retry = () => {
    host.verify();
    refresh();
  };
  const request = useEffectEvent(async (id: number) => {
    if (changing.current || offline) return;
    if (!canRead) {
      if (denied) setState({});
      return;
    }
    try {
      const result = await host.get();
      if (id !== generation.current) return;
      if (result.status === "ok")
        setState((last) => ({
          access: result.access,
          checkedSession: identity,
          changed: last.changed ?? false,
        }));
      else setState({ problem: "unavailable" });
    } catch (error) {
      if (id === generation.current)
        setState((last) =>
          error &&
          typeof error === "object" &&
          "_tag" in error &&
          error._tag === "EnvironmentAuthorizationError"
            ? { problem: "unavailable" }
            : last.access
              ? { ...last, problem: "offline" }
              : { problem: "upgrade" },
        );
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh host authority after a lifecycle boundary, ignoring superseded RPCs.
  useEffect(() => {
    const id = ++generation.current;
    void request(id);
    return () => {
      generation.current++;
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- request is a useEffectEvent; these lifecycle boundaries intentionally trigger a refresh
    session,
    sessionGeneration,
    key,
    environmentId,
    offline,
    canRead,
    denied,
    canManage,
    attempt,
  ]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Watch authorization changes on the owning host and revalidate missed notifications.
  useEffect(() => {
    const unsubscribe = watch(refresh);
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", visible);
    window.addEventListener("pageshow", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", visible);
      window.removeEventListener("pageshow", visible);
      document.removeEventListener("visibilitychange", visible);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- re-subscribe when environmentId or owner key changes
  }, [watch, environmentId, key, refresh]);
  async function decide(decision: ProjectFileDecision) {
    if (!state.access || !canRead || !canManage || offline || changing.current) return;
    changing.current = true;
    generation.current++;
    setState({ ...state, busy: true, changed: false });
    try {
      const result = await host.set({ ref: owner, version: state.access.version, decision });
      if (result.status === "ok") setState({ access: result.access, checkedSession: identity });
      else if (result.status === "permission_denied") setState({ problem: "unavailable" });
      else setState({ ...state, changed: true });
    } catch {
      setState({ ...state, changed: true });
    }
    changing.current = false;
    refresh();
  }
  // Keep an existing draft visible but do not resume its bridge until this session is checked.
  const revalidating = !!state.access && state.checkedSession !== identity;
  const paused = offline || state.problem === "offline" || !canRead || revalidating;
  const blocked = (!offline && denied) || state.problem === "unavailable";
  const message = blocked ? (
    <T>This device cannot read project files.</T>
  ) : offline || !canRead || state.problem === "offline" ? (
    <T>Reconnect to check project access.</T>
  ) : state.problem === "upgrade" ? (
    <T>Could not check file access. Update Bottega on the connected computer and try again.</T>
  ) : null;
  const notice = message ? (
    <div className="flex flex-wrap items-center justify-center gap-2 p-3 text-sm" role="alert">
      {message}
      <Button size="sm" variant="outline" onClick={retry}>
        <T>Check access again</T>
      </Button>
    </div>
  ) : null;
  return {
    connectionKey: JSON.stringify([session, sessionGeneration]),
    access: blocked ? undefined : state.access,
    paused,
    busy: !!state.busy,
    changed: state.changed,
    notice,
    decide,
    refresh,
    reopen: () => {
      setState({});
      refresh();
    },
  };
}

type Controls = ReturnType<typeof useWorkspaceAccess>;
function Consent({
  control,
  name,
  projectName,
}: {
  control: Controls;
  name: string;
  projectName: string;
}) {
  const { access, busy, decide, changed } = control;
  if (!access) return null;
  const first = access.prompt === "first";
  return (
    <section className="mx-auto w-full max-w-md space-y-4 rounded-xl border bg-card p-5 text-sm">
      <div className="space-y-1">
        <h2 className="text-base font-medium" dir="auto">
          {name}
        </h2>
        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <FolderIcon className="size-4 shrink-0" />
          <span className="truncate" dir="auto">
            {projectName}
          </span>
        </div>
      </div>
      {access.read.length ? (
        <div className="space-y-2">
          <h3 className="font-medium">
            <T>Current access</T>
          </h3>
          <AccessRules read={access.read} write={access.write} />
        </div>
      ) : null}
      <div className="space-y-2">
        <h3 className="font-medium">
          {first ? <T>Requested access</T> : <T>Additional access</T>}
        </h3>
        <AccessRules read={access.pendingReads} write={access.pendingWrites} />
        <WriteLimits limits={access.writeLimits} write={access.pendingWrites} />
      </div>
      {changed ? (
        <p role="alert">
          <T>Access changed. Review the latest request.</T>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void decide(first ? "view_only" : "keep_current")}
        >
          {first ? <T>Allow viewing only</T> : <T>Keep current access</T>}
        </Button>
        <Button disabled={busy} onClick={() => void decide(first ? "allow_current" : "allow_new")}>
          <T>Allow</T>
        </Button>
      </div>
    </section>
  );
}
export function FileTabBadge(props: Target) {
  const { access, paused } = useWorkspaceAccess(props);
  return access && (paused || !access.write.length) ? <ViewOnly compact /> : null;
}
export function FileSettings(props: Target) {
  const control = useWorkspaceAccess(props);
  return (
    <>
      <FileSettingsContent control={control} />
      {props.owner.kind === "installedProject" &&
      control.access &&
      !control.paused &&
      control.access.prompt === "none" ? (
        <AppAiModelChoice
          environmentId={props.environmentId}
          target={{ ref: props.owner, version: control.access.version }}
        />
      ) : null}
    </>
  );
}
export function FileSettingsContent({ control }: { control: Controls }) {
  const { access, notice, busy, decide, changed } = control;
  if (notice || !access) return notice ?? <Spinner />;
  const writable = access.write.length > 0;
  const available = access.availableWrites ?? access.write;
  const expanded = access.declinedWriteLimits ?? [];
  return (
    <section className="space-y-3 text-sm">
      <h3 className="font-medium">
        <T>Project files</T>
      </h3>
      <AccessRules read={access.read} write={access.write} />
      {access.declinedWrites.length || access.declinedReads.length || expanded.length ? (
        <div className="space-y-2 rounded-md bg-muted/60 p-3">
          <h4 className="text-xs font-medium">
            <T>Not allowed</T>
          </h4>
          <AccessRules read={access.declinedReads} write={access.declinedWrites} />
          <WriteLimits limits={expanded} write={available} />
          {access.declinedReads.length && access.canManage ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void decide("allow_reads")}
            >
              <T>Allow additional reading</T>
            </Button>
          ) : null}
          {(access.declinedWrites.length || expanded.length) &&
          access.canManage &&
          available.length ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void decide("allow_all_writes")}
            >
              <T>Allow all listed changes</T>
            </Button>
          ) : null}
        </div>
      ) : null}
      {available.length ? (
        <div className="space-y-2 border-t pt-3">
          <label className="flex items-center justify-between gap-3">
            <T>Allow changes to project files</T>
            <Switch
              checked={writable}
              disabled={busy || !access.canManage || access.prompt !== "none"}
              onCheckedChange={(next) => void decide(next ? "allow_writes" : "view_only")}
            />
          </label>
          {!writable ? <AccessRules read={[]} write={available} /> : null}
          <WriteLimits limits={access.writeLimits} write={available} />
        </div>
      ) : null}
      {!access.canManage ? (
        <p className="text-xs text-muted-foreground">
          <T>Manage access on a device with full permissions.</T>
        </p>
      ) : null}
      {changed ? (
        <p role="alert">
          <T>Access changed. Review the latest request.</T>
        </p>
      ) : null}
    </section>
  );
}
export type WorkspaceDocument = { detail: AppDetail; storage?: "project" | "memory" };
type GateProps = Target & {
  projectName: string;
  name: string;
  load: (access: ProjectFileAccess) => Promise<WorkspaceDocument | undefined>;
  children: (current: WorkspaceDocument, workspace: WorkspaceFrame) => ReactNode;
};
export function WorkspaceGate(props: GateProps) {
  const control = useWorkspaceAccess(props);
  return <WorkspaceDocumentView {...props} control={control} />;
}
export function WorkspaceDocumentView({
  owner,
  projectName,
  name,
  load,
  children,
  control,
}: GateProps & { control: Controls }) {
  const { access, notice, paused, refresh } = control;
  const { connectionKey } = control;
  const [current, setCurrent] = useState<WorkspaceDocument & { connectionKey: string }>();
  const [failed, setFailed] = useState(false);
  const open = useEffectEvent(async (access: ProjectFileAccess) => load(access));
  const readable = !!access?.read.length;
  const needsConsent = access && access.prompt !== "none";
  const changed =
    !!current &&
    (current.connectionKey !== connectionKey ||
      current.detail.activationId !== access?.version.activationId ||
      current.detail.snapshotId !== access?.version.snapshotId);
  if (!readable && current) setCurrent(undefined);
  const expectedAppId = owner.kind === "project" ? owner.appId : undefined;
  const activation = access?.version.activationId;
  const snapshot = access?.version.snapshotId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Acquire a fresh document only after a matching grant. Never replace an open editor implicitly.
  useEffect(() => {
    if (current || !readable || needsConsent || paused || !access) return;
    let active = true;
    void open(access).then(
      (next) => {
        if (!active) return;
        const detail = next?.detail;
        if (
          !detail ||
          detail.projectId !== owner.projectId ||
          (expectedAppId !== undefined && detail.appId !== expectedAppId) ||
          !detail.manifest.projectFiles ||
          detail.activationId !== activation ||
          detail.snapshotId !== snapshot ||
          detail.accessExpiresAt <= Date.now()
        ) {
          setFailed(true);
          return;
        }
        setFailed(false);
        setCurrent({ ...next, detail, connectionKey });
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [
    current,
    connectionKey,
    readable,
    needsConsent,
    paused,
    access,
    activation,
    snapshot,
    owner.projectId,
    expectedAppId,
  ]);
  const consent =
    needsConsent && !paused ? (
      <Consent control={control} name={name} projectName={projectName} />
    ) : null;
  if (notice && !access) return notice;
  if (!access)
    return (
      <div className="m-auto">
        <Spinner />
      </div>
    );
  if (paused && !current)
    return (
      notice ?? (
        <div className="m-auto">
          <Spinner />
        </div>
      )
    );
  if (!readable || !current) {
    if (consent) return <div className="min-h-0 flex-1 overflow-auto p-3">{consent}</div>;
    if (notice) return notice;
    if (!readable)
      return (
        <div className="m-auto space-y-3 p-4 text-sm">
          <p>
            <T>This version needs new read access.</T>
          </p>
          {access.canManage && access.declinedReads.length ? (
            <>
              <AccessRules read={access.declinedReads} write={[]} />
              <Button disabled={control.busy} onClick={() => void control.decide("allow_reads")}>
                <T>Allow additional reading</T>
              </Button>
            </>
          ) : (
            <T>Manage access on a device with full permissions.</T>
          )}
        </div>
      );
    if (failed)
      return (
        <div className="m-auto space-y-3 p-4 text-sm" role="alert">
          <p>
            <T>Could not open this version. Check access or update Bottega.</T>
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setFailed(false);
              control.reopen();
            }}
          >
            <T>Try again</T>
          </Button>
        </div>
      );
    return (
      <div className="m-auto">
        <Spinner />
      </div>
    );
  }
  const frozen = paused || changed || !!needsConsent;
  const effective: ProjectFileAccess = frozen
    ? { ...access, read: [], write: [], reason: "read_only" }
    : access;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {notice}
      {changed && !needsConsent && !paused ? (
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm" role="status">
          <span className="flex-1">
            <T>This App changed. Copy any unsaved text before reopening.</T>
          </span>
          <Button
            size="sm"
            onClick={() => {
              setCurrent(undefined);
              control.reopen();
            }}
          >
            <T>Reopen</T>
          </Button>
        </div>
      ) : null}
      {children(current, { access: effective, paused: frozen, recheck: refresh })}
      {consent ? (
        <div className="absolute inset-0 z-10 overflow-auto bg-background p-3">{consent}</div>
      ) : null}
    </div>
  );
}
