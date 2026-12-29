/**
 * [INPUT]: A Space location, authenticated environment and optional table or result reference.
 * [OUTPUT]: Projectless Base document, explicit table chooser, draft handoff and management actions.
 * [POS]: The host owns the source and only responds to the active sandbox's window.
 * [PROTOCOL]: Update this header when making changes.
 */
import { selectedRowCount } from "./ScopeText";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  BaseProblem,
  isBaseProblem,
  frameReply,
  makeBaseBridge,
  type BaseEndpoint,
} from "@t3tools/client-runtime/bottega/base-access";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppDataId, BaseCatalog, BaseQuery, BaseViewScope } from "@t3tools/contracts/bottega";
import { T, useGT, useLocale } from "gt-react";
import { ChevronLeftIcon, DatabaseIcon, ShieldCheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { isElectron } from "~/env";
import { useTheme } from "~/hooks/useTheme";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentHttpBaseUrl, useEnvironments } from "~/state/environments";
import { useEnvironmentScope, useEnvironmentSessionId } from "~/state/session";
import { resolveEmbedOrigin } from "../apps/appNavigation.logic";
import { appDataChanges } from "../apps/appRpc";
import { AccessList } from "./AccessList";
import { attachSelection, baseClient, webBaseStore } from "./client";
type Props = {
  environmentId: EnvironmentId;
  dataId?: AppDataId;
  projectId?: ProjectId;
  initialPermissions?: boolean;
  result?: BaseViewScope;
  tableId?: string | undefined;
  reference?: string | undefined;
  onBack: () => void;
  manage: () => void;
};
type Loaded = {
  records?: BaseViewScope["records"];
  endpoint: BaseEndpoint;
  catalog: BaseCatalog;
  entry?: string;
  tableId?: string;
  query?: BaseQuery;
};
export function IndependentBasePage(props: Props) {
  const session = useEnvironmentSessionId(props.environmentId);
  return (
    <SessionPage
      key={JSON.stringify([
        session,
        props.environmentId,
        props.projectId,
        props.dataId,
        props.tableId,
        props.reference,
      ])}
      {...props}
    />
  );
}
function SessionPage({
  environmentId,
  dataId,
  projectId,
  initialPermissions,
  result: opened,
  tableId,
  reference,
  onBack,
  manage,
}: Props) {
  const gt = useGT();
  const navigate = useNavigate();
  const locale = useLocale();
  const { resolvedTheme: theme } = useTheme();
  const host = useEnvironmentHttpBaseUrl(environmentId);
  const canManage = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const canClean = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const { environments: machines } = useEnvironments();
  const threads = useQuietThreadShells();

  const [choice, select] = useState(tableId);
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [attempt, retry] = useState({ id: 0, code: "" });
  const [permissions, setPermissions] = useState(!!initialPermissions);
  const [count, setCount] = useState(0);
  const [selection, setSelection] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Renew the signed frame URL for the current source and session.
  useEffect(() => {
    if (!host) return;
    let current = true;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const client = await baseClient(environmentId, attempt.code || undefined);
      const catalog = await client.call<BaseCatalog>({
        op: "describe",
        target: projectId ? { kind: "project", projectId } : { kind: "appData", dataId: dataId! },
      });
      const target = choice ?? (catalog.tables.length === 1 ? catalog.tables[0]!.id : undefined);
      if (!current) return;
      if (!target) {
        setLoaded({ endpoint: client, catalog });
        setError("");
        return;
      }
      if (!catalog.tables.some((t) => t.id === target)) throw new BaseProblem({ code: "stale" });
      const embedOrigin = resolveEmbedOrigin();
      const mount = await client.call<{ entryUrl: string; expiresAt: number }>({
        op: "openBaseView",
        source: catalog.source,
        tableId: target,
        ...(embedOrigin ? { embedOrigin } : {}),
      });
      if (!current) return;
      const result =
        opened ??
        (reference
          ? (JSON.parse(
              sessionStorage.getItem("base-result:" + reference) ?? "null",
            ) as BaseViewScope | null)
          : null);
      if (
        (opened || reference) &&
        (!result ||
          result.source.sourceId !== catalog.source.sourceId ||
          result.source.generation !== catalog.source.generation ||
          result.tableId !== target)
      )
        throw new BaseProblem({ code: "stale" });
      setLoaded({
        endpoint: client,
        catalog,
        tableId: target,
        entry: new URL(mount.entryUrl, host).href,
        ...(result ? { query: result.query, records: result.records } : {}),
      });
      setError("");
      renewal = setTimeout(
        () => retry((v) => ({ id: v.id + 1, code: "" })),
        Math.max(1000, mount.expiresAt - Date.now() - 5000),
      );
    };
    void load().catch((e) => {
      if (current) {
        setError(isBaseProblem(e) ? e.code : "unavailable");
        setLoaded(undefined);
      }
    });
    return () => {
      current = false;
      clearTimeout(renewal);
    };
  }, [host, environmentId, attempt, dataId, projectId, choice, reference, opened]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Attach the message bridge only to the current sandboxed frame.
  useEffect(() => {
    if (!loaded?.tableId || !loaded.entry) return;
    const bridge = makeBaseBridge({
      endpoint: loaded.endpoint,
      catalog: loaded.catalog,
      tableId: loaded.tableId,
      store: webBaseStore,
      locale,
      theme,
      query: loaded.query,
      records: loaded.records,
      ask: async (id, n) => {
        setCount(n);
        setSelection(id);
      },
    });
    const receive = (event: MessageEvent) => {
      const source = frame.current?.contentWindow;
      if (!source || source !== event.source || event.origin !== "null") return;
      frameReply(bridge, event.data, (reply) => {
        if (source === frame.current?.contentWindow) source.postMessage(reply, "*");
      });
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [loaded, locale, theme]);

  const table = loaded?.catalog.tables.find((t) => t.id === loaded.tableId);
  const goBack = () => {
    if (selection) setSelection("");
    else if (initialPermissions) onBack();
    else if (permissions) setPermissions(false);
    else if (choice && !tableId && loaded && loaded.catalog.tables.length > 1) select(undefined);
    else onBack();
  };
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <WorkspacePageHeader electron={isElectron}>
        <Button variant="ghost" size="icon-sm" aria-label={gt`Back`} onClick={goBack}>
          <ChevronLeftIcon />
        </Button>
        <div className="min-w-0 flex-1 truncate text-sm font-medium">
          {loaded?.catalog.label ?? gt`Base`}
          {table ? " / " + (table.events ? gt`Posts` : table.name) : ""}
        </div>
        {canManage && loaded ? (
          <Button variant="ghost" size="sm" onClick={() => setPermissions(!permissions)}>
            <ShieldCheckIcon />
            <T>Access</T>
          </Button>
        ) : null}
        {dataId && canClean ? (
          <Button variant="ghost" size="sm" onClick={manage}>
            <DatabaseIcon />
            <T>Manage data</T>
          </Button>
        ) : null}
      </WorkspacePageHeader>
      {error || !host ? (
        <div className="m-auto flex max-w-md flex-col gap-3 p-6 text-sm">
          {error === "verify" || error === "changed" ? (
            <>
              {error === "changed" ? (
                <T>The computer’s identity changed. Verify it before continuing.</T>
              ) : null}
              <T>Enter the device code shown in Base on the other computer.</T>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </>
          ) : error === "update_x" ? (
            <T>Update X on the source computer to filter by viewing date.</T>
          ) : error === "unsupported" ? (
            <T>Update Bottega on the connected computer to use Base.</T>
          ) : error === "stale" ? (
            <T>This table is no longer available.</T>
          ) : (
            <T>Base could not connect. Check the computer and try again.</T>
          )}
          <Button variant="outline" onClick={() => retry((v) => ({ id: v.id + 1, code }))}>
            <T>Try again</T>
          </Button>
        </div>
      ) : !loaded ? (
        <p className="m-auto text-sm text-muted-foreground">
          <T>Opening Base…</T>
        </p>
      ) : null}
      {loaded && permissions ? (
        <AccessList client={loaded.endpoint} catalog={loaded.catalog} tableId={loaded.tableId} />
      ) : null}
      {loaded && !permissions && selection ? (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2 overflow-auto p-4">
          <h2 className="mb-2 text-sm font-medium">
            <T>Choose a conversation</T>
          </h2>
          {threads.map((thread) => (
            <Button
              key={thread.environmentId + thread.id}
              variant="ghost"
              className="justify-start"
              onClick={() =>
                void attachSelection(
                  thread.environmentId,
                  thread.id,
                  loaded.catalog.source,
                  loaded.tableId!,
                  selection,
                  [
                    table?.events ? gt`Posts` : table?.name,
                    loaded.catalog.label,
                    machines.find((m) => m.environmentId === environmentId)?.label,
                    count ? selectedRowCount(count, gt) : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  loaded.endpoint,
                ).then(
                  () =>
                    navigate({
                      to: "/$environmentId/$threadId",
                      params: { environmentId: thread.environmentId, threadId: thread.id },
                    }),
                  () => setError("offline"),
                )
              }
            >
              <span className="truncate">{thread.title || gt`New thread`}</span>
              <span className="ms-auto text-xs text-muted-foreground">
                {machines.find((m) => m.environmentId === thread.environmentId)?.label}
              </span>
            </Button>
          ))}
          {!threads.length ? (
            <p>
              <T>Start a conversation to add a Base selection.</T>
            </p>
          ) : null}
        </div>
      ) : null}
      {dataId ? <DataRefresh environmentId={environmentId} dataId={dataId} frame={frame} /> : null}
      {host && loaded?.entry ? (
        <iframe
          ref={frame}
          title={gt`Base`}
          src={loaded.entry}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className={selection || permissions ? "hidden" : "min-h-0 w-full flex-1 border-0"}
        />
      ) : null}
      {loaded && !loaded.entry && !permissions ? (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2 p-4">
          {loaded.catalog.tables.map((t) => (
            <Button
              key={t.id}
              className="justify-start"
              variant="ghost"
              onClick={() => select(t.id)}
            >
              {t.name}
            </Button>
          ))}
          {!loaded.catalog.tables.length ? <T>No visible tables</T> : null}
        </div>
      ) : null}
    </section>
  );
}

function DataRefresh({
  environmentId,
  dataId,
  frame,
}: {
  environmentId: EnvironmentId;
  dataId: AppDataId;
  frame: React.RefObject<HTMLIFrameElement | null>;
}) {
  const change = useAtomValue(appDataChanges({ environmentId, input: { dataId, tables: [] } }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Deliver committed source changes to the isolated grid.
  useEffect(() => {
    if (AsyncResult.isSuccess(change))
      frame.current?.contentWindow?.postMessage({ type: "base-view:refresh" }, "*");
  }, [change, frame]);
  return null;
}
