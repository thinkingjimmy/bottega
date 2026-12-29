/**
 * [INPUT]: A host-owned App target, Agent inventory and settings change notifications.
 * [OUTPUT]: Live per-document model bindings and a visible account notice outside the sandbox.
 * [POS]: One protocol for App pages, panels, independent windows and host settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import { mayForwardAppAi } from "./appAiVisibility.logic";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { AppAiHost, AppDbTarget } from "@t3tools/client-runtime/bottega/app-bridge";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AppAiDocument,
  AppAiSelection,
  AppAiTarget,
  AppAiSelections,
  AppDetail,
  ProjectFileAccess,
} from "@t3tools/contracts/bottega";
import { appSourceKey } from "@t3tools/contracts/bottega";
import { T, Var } from "gt-react";
import { useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import { environmentCatalog } from "~/connection/catalog";
import { useEnvironmentConnection } from "~/state/presentation";
import { useEnvironmentSessionId } from "~/state/session";
import { resolveAiSelections, runAppCommand } from "./appRpc";

function targetOverride(target: AppAiTarget, overrides: Readonly<Record<string, unknown>>) {
  const ref = "ref" in target ? target.ref : target;
  if (!("bindingId" in ref)) return overrides[appSourceKey(ref)];
  for (const [key, value] of Object.entries(overrides)) {
    let tuple: unknown;
    try {
      tuple = JSON.parse(key);
    } catch {
      continue;
    }
    if (
      Array.isArray(tuple) &&
      tuple[0] === "v2" &&
      tuple[1] === "installedProject" &&
      tuple[2] === ref.projectId &&
      tuple[5] === ref.installationId &&
      tuple[6] === ref.bindingId
    )
      return value;
  }
  return null;
}

export function useAiSelections(environmentId: EnvironmentId, target: AppAiTarget | undefined) {
  const registry = useContext(RegistryContext);
  const session = useEnvironmentSessionId(environmentId);
  const sessionGeneration = useAtomValue(environmentCatalog.sessionGenerationAtom(environmentId));
  const { connection } = useEnvironmentConnection(environmentId);
  const enabled = useAtomValue(resolveAiSelections.permissionAtom(environmentId));
  const providers = useEnvironmentProvidersIgnoringCheckedAt().get(environmentId) ?? [];
  const settings = useEnvironmentSettings(environmentId);
  const [attempt, setAttempt] = useState(0);
  const refresh = useStableCallback(() => setAttempt((a) => a + 1));
  const key =
    target && enabled && (!connection || connection.phase === "connected")
      ? JSON.stringify([
          environmentId,
          session,
          sessionGeneration,
          target,
          attempt,
          targetOverride(target, settings.appAiModelOverrides),
          settings.textGenerationModelSelection,
          settings.projectSettingsOverrides[
            "ref" in target ? target.ref.projectId : target.projectId
          ]?.providerInstances,
          providers.map((p) => [
            p.instanceId,
            p.driver,
            p.displayName,
            p.enabled,
            p.installed,
            p.availability,
            p.status,
            p.auth,
            p.models,
          ]),
        ])
      : undefined;
  const identity = target
    ? JSON.stringify([environmentId, session, sessionGeneration, target])
    : undefined;
  const [resolved, setResolved] = useState<{
    key: string;
    identity: string;
    value: AppAiSelections;
  }>();
  const fetchTargets = useStableCallback((input: AppAiTarget) =>
    runAppCommand(registry, resolveAiSelections, { environmentId, input }),
  );
  const readTarget = useStableCallback(() => target);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Discard all replies for a previous connection, declaration, account or project policy.
  useEffect(() => {
    const input = readTarget();
    if (!key || !input || !identity) return;
    let live = true;
    void fetchTargets(input).then(
      (value) => {
        if (live) setResolved({ key, identity, value });
      },
      () => {
        if (live) setResolved({ key, identity, value: { status: "agent_unavailable" } });
      },
    );
    window.addEventListener("online", refresh);
    return () => {
      live = false;
      window.removeEventListener("online", refresh);
    };
  }, [key, identity, readTarget, fetchTargets, refresh]);
  const current = key && resolved?.key === key ? resolved.value : undefined;
  return {
    refresh,
    settings,
    providers,
    pending: !!key && !current,
    previous:
      key && identity === resolved?.identity && resolved?.value.status === "ok"
        ? resolved.value
        : undefined,
    data: current?.status === "ok" ? current : undefined,
  };
}

export function aiDocument(
  app: AppDetail,
  db: AppDbTarget | undefined,
  access: ProjectFileAccess | undefined,
): AppAiDocument | undefined {
  if (
    !app.manifest.ai?.functions.length ||
    app.builtIn ||
    db?.kind === "appData" ||
    !app.activationId
  )
    return;
  const projectId = app.projectId;
  const version = access?.version ?? {
    snapshotId: app.snapshotId,
    activationId: app.activationId,
    grantRevision: null,
  };
  if (version.snapshotId !== app.snapshotId || version.activationId !== app.activationId) return;
  if (db?.kind === "installedProject") {
    if (!access) return;
    const { installationId, bindingId } = db.ref;
    return { ref: { kind: "installedProject", projectId, installationId, bindingId }, version };
  }
  return { ref: { kind: "project", projectId, appId: app.appId }, version };
}

export function AiNotice({
  targets,
  container,
  unavailable,
}: {
  targets: readonly AppAiSelection[];
  container: RefObject<HTMLDivElement | null>;
  unavailable: boolean;
}) {
  const fallbacks = targets.filter((t) => t.reason === "api_fallback");
  const same =
    fallbacks.length === 2 &&
    fallbacks[0]?.expectedSelection.instanceId === fallbacks[1]?.expectedSelection.instanceId &&
    fallbacks[0]?.expectedSelection.model === fallbacks[1]?.expectedSelection.model;
  if (!fallbacks.length && !unavailable) return null;
  return (
    <div
      ref={container}
      role="status"
      aria-live="polite"
      className="shrink-0 border-b bg-muted/40 px-3 py-2 text-xs leading-5 text-foreground [overflow-wrap:anywhere]"
    >
      {(same ? fallbacks.slice(0, 1) : fallbacks).map((t) => (
        <p key={t.access}>
          {!same && fallbacks.length > 1 ? (
            <span className="me-2 font-medium">
              {t.access === "none" ? <T>Input only</T> : <T>Project access</T>}
            </span>
          ) : null}
          <T>
            AI calls will use <Var>{t.provider}</Var> · <Var>{t.account}</Var> ·{" "}
            <Var>{t.expectedSelection.model}</Var>.
          </T>
        </p>
      ))}
      {unavailable ? (
        <p>
          <T>Choose an available Agent in App settings to use AI.</T>
        </p>
      ) : null}
    </div>
  );
}

export function useAppAiHost(
  environmentId: EnvironmentId,
  target: AppAiDocument | undefined,
  active: boolean,
  frame: RefObject<HTMLIFrameElement | null>,
) {
  const { data, refresh, pending } = useAiSelections(environmentId, target);
  const container = useRef<HTMLDivElement>(null);
  const rendered = useRef(false);
  const revision = data?.selections.map((t) => t.expectedSelection.selectionRevision).join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Require a visible paint of this exact notice before accepting an App request.
  useLayoutEffect(() => {
    rendered.current = false;
    if (!active || !revision) return;
    let paint = requestAnimationFrame(() => {
      paint = requestAnimationFrame(() => {
        rendered.current = true;
      });
    });
    return () => {
      cancelAnimationFrame(paint);
      rendered.current = false;
    };
  }, [revision, active]);
  const host: AppAiHost | undefined =
    target && data
      ? {
          document: target,
          selections: data.selections,
          refresh,
          visible: (binding) =>
            active &&
            mayForwardAppAi(
              frame.current,
              target.ref.kind === "installedProject",
              binding.reason === "api_fallback",
              rendered.current ? container.current : null,
            ),
        }
      : undefined;
  return {
    host,
    notice: target ? (
      <AiNotice
        targets={data?.selections ?? []}
        unavailable={!pending && !data?.selections.length}
        container={container}
      />
    ) : null,
  };
}
