/**
 * [INPUT]: A connected host, requested table or in-place answer and authenticated Base client.
 * [OUTPUT]: The current catalog, renewable document and retry action for one session.
 * [POS]: Controls document lifetime independently of the signed URL used to load its assets.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useEffect, useRef, useState } from "react";
import {
  BaseProblem,
  baseDocumentKey,
  isBaseProblem,
  type BaseEndpoint,
} from "@t3tools/client-runtime/bottega/base-access";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { AppDataId, BaseCatalog, BaseQuery, BaseViewScope } from "@t3tools/contracts/bottega";
import { resolveEmbedOrigin } from "../apps/appNavigation.logic";
type Loaded = {
  records?: BaseViewScope["records"];
  endpoint: BaseEndpoint;
  catalog: BaseCatalog;
  document?: { key: string; entry: string };
  tableId?: string;
  query?: BaseQuery;
};

export function useBaseDocument({
  host,
  environmentId,
  dataId,
  projectId,
  choice,
  opened,
  connect,
}: {
  host: string | null;
  environmentId: EnvironmentId;
  dataId?: AppDataId | undefined;
  projectId?: ProjectId | undefined;
  choice?: string | undefined;
  opened?: BaseViewScope | undefined;
  connect: (environmentId: EnvironmentId, code?: string) => Promise<BaseEndpoint>;
}) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const submitted = useRef<{ attempt: number; code: string } | null>(null);
  const reload = (code?: string) => {
    submitted.current = code ? { attempt: attempt + 1, code } : null;
    retry(attempt + 1);
  };
  // A missing host unmounts the sandbox. Its entry URL cannot be used to load
  // another document, even if the same computer later comes back.
  if (!host && loaded) setLoaded(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Renew the signed frame URL for the current source and session.
  useEffect(() => {
    if (!host) return;
    let current = true;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      // A device code enrolls the client once, even if the next table load fails.
      const code = submitted.current?.attempt === attempt ? submitted.current.code : undefined;
      submitted.current = null;
      const client = await connect(environmentId, code);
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
      if (
        opened &&
        (opened.source.sourceId !== catalog.source.sourceId ||
          opened.source.generation !== catalog.source.generation ||
          opened.tableId !== target)
      )
        throw new BaseProblem({ code: "stale" });
      const key = baseDocumentKey(client, catalog, target);
      const entry = new URL(mount.entryUrl, host).href;
      setLoaded((previous) => ({
        endpoint: client,
        catalog,
        tableId: target,
        document: previous?.document?.key === key ? previous.document : { key, entry },
        ...(opened ? { query: opened.query, records: opened.records } : {}),
      }));
      setError("");
      renewal = setTimeout(
        () => retry((v) => v + 1),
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
  }, [host, environmentId, attempt, dataId, projectId, choice, opened, connect]);

  return { loaded, error, reload };
}
