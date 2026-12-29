/**
 * [INPUT]: A connected host, requested table or saved result and authenticated Base client.
 * [OUTPUT]: The current catalog, renewable document and retry action for one session.
 * [POS]: Controls document lifetime independently of the signed URL used to load its assets.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useEffect, useState } from "react";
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
  reference,
  opened,
  connect,
}: {
  host: string | null;
  environmentId: EnvironmentId;
  dataId?: AppDataId | undefined;
  projectId?: ProjectId | undefined;
  choice?: string | undefined;
  reference?: string | undefined;
  opened?: BaseViewScope | undefined;
  connect: (environmentId: EnvironmentId, code?: string) => Promise<BaseEndpoint>;
}) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState({ id: 0, code: "" });
  // A missing host unmounts the sandbox. Its entry URL cannot be used to load
  // another document, even if the same computer later comes back.
  if (!host && loaded) setLoaded(undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Renew the signed frame URL for the current source and session.
  useEffect(() => {
    if (!host) return;
    let current = true;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const client = await connect(environmentId, attempt.code || undefined);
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
      const key = baseDocumentKey(client, catalog, target);
      const entry = new URL(mount.entryUrl, host).href;
      setLoaded((previous) => ({
        endpoint: client,
        catalog,
        tableId: target,
        document: previous?.document?.key === key ? previous.document : { key, entry },
        ...(result ? { query: result.query, records: result.records } : {}),
      }));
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
  }, [host, environmentId, attempt, dataId, projectId, choice, reference, opened, connect]);

  return { loaded, error, setError, reload: (code = "") => retry((v) => ({ id: v.id + 1, code })) };
}
