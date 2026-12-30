/**
 * [INPUT]: A verified catalog and the host's current management session.
 * [OUTPUT]: Table or database grants, direct revocation and first-device verification.
 * [POS]: Shared by the App and project Base access menus.
 * [PROTOCOL]: Update this header when making changes.
 */
import { ScopeText } from "./ScopeText";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  authorizeProject,
  destinationKey,
  destinations,
  needsGrantRefresh,
  pendingRevocations,
  revokeGrant,
  type Destination,
} from "@t3tools/client-runtime/bottega/base-management";
import { baseClient, webBaseStore } from "./client";
import { useEffect, useState } from "react";
import { baseTableLabel, type BaseEndpoint } from "@t3tools/client-runtime/bottega/base-access";
import type {
  BaseCatalog,
  BasePermissions,
  BaseGrantInfo,
  BaseQuery,
} from "@t3tools/contracts/bottega";
import { T, useGT, useMessages } from "gt-react";
import { Button } from "~/components/ui/button";
import { useEnvironments } from "~/state/environments";
import { useAtomValue } from "@effect/atom-react";
import { environmentProjects } from "~/state/projects";

export function AccessList({
  client,
  catalog,
  tableId,
  onStale,
}: {
  client: BaseEndpoint;
  catalog: BaseCatalog;
  tableId?: string | undefined;
  onStale: () => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const [all, setAll] = useState(!tableId);
  const [access, setGrants] = useState<{ key: string } & BasePermissions>();
  const [error, setError] = useState(false);
  const [code, setCode] = useState("");
  const { environments: machines } = useEnvironments();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const [revision, setRevision] = useState(0);
  const [choices, setChoices] = useState<Destination[]>([]);
  const [choice, choose] = useState("");
  const [date, setDate] = useState<"today" | "all">("today");
  const [scheduled, schedule] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState<BaseCatalog>();
  const [pending, setPending] = useState<string[]>([]);
  const [selected, select] = useState(tableId ?? catalog.tables[0]?.id ?? "");
  const table = catalog.tables.find((t) => t.id === selected);
  const target = catalog.source.target;
  const sourceHosts = JSON.stringify(machines.map((m) => [m.environmentId, m.label]));
  const recipient = choices.find((p) => destinationKey(p) === choice);
  const query: BaseQuery = table?.events ? { date } : {};
  const grantKey = JSON.stringify([catalog.source.sourceId, tableId, all, revision]);
  const grants = access?.key === grantKey ? access.rows : undefined;
  const legacy = access?.key === grantKey ? access.legacy : [];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh the receiving projects from the active host connections.
  useEffect(() => {
    let active = true;
    const hosts = JSON.parse(sourceHosts) as [EnvironmentId, string][];
    void destinations(hosts.map(([id, label]) => ({ label, open: () => baseClient(id) }))).then(
      (list) => {
        if (active)
          setChoices(
            list.filter(
              (d) =>
                !(
                  target.kind === "project" &&
                  d.mini.identity.id === catalog.source.environmentId &&
                  d.projectId === target.projectId
                ),
            ),
          );
      },
    );
    return () => {
      active = false;
    };
  }, [sourceHosts, catalog, target]);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(false);
    setNotice("");
    try {
      await fn();
      setRevision((v) => v + 1);
    } catch (e) {
      if (needsGrantRefresh(e)) {
        setStale(catalog);
        setNotice(gt`The table changed. Review the fields before granting access.`);
        onStale();
      } else setError(true);
    }
    setBusy(false);
  };
  const revoke = async (g: BaseGrantInfo) => {
    const profile = choices.find((c) => c.mini.identity.id === g.mini)?.mini.profile;
    const state = await revokeGrant(webBaseStore, client, g, profile, (id) =>
      baseClient(EnvironmentId.make(id)),
    );
    setNotice(
      state === "revoked"
        ? gt`Access revoked`
        : state === "offline"
          ? gt`No computer has been notified. Reopen Bottega on this device when online.`
          : gt`Revocation pending. Reopen Bottega on this device when online.`,
    );
  };
  const allow = async () => {
    if (!recipient || !table) return;
    await authorizeProject(client, recipient, catalog, table.id, query, scheduled);
    choose("");
    schedule(false);
    setNotice(gt`Project access granted`);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read the source grants and this device’s pending revocations on each change.
  useEffect(() => {
    let current = true;
    void pendingRevocations(webBaseStore, client).then(
      (ids) => {
        if (current) setPending(ids);
      },
      () => {
        if (current) setError(true);
      },
    );
    void client
      .call<BasePermissions>({
        op: "grants",
        review: true,
        source: catalog.source,
        ...(all || !tableId ? {} : { tableId }),
      })
      .then(
        (list) => {
          if (current) {
            setGrants({ key: grantKey, ...list });
            setError(false);
          }
        },
        () => {
          if (current) setError(true);
        },
      );
    return () => {
      current = false;
    };
  }, [client, catalog, grantKey, all, tableId]);
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-3 overflow-auto p-4 text-sm">
      <h2 className="font-medium">
        <T>Access permissions</T>
      </h2>
      {tableId ? (
        <div className="flex gap-2">
          <Button
            variant={all ? "ghost" : "secondary"}
            onClick={() => {
              setAll(false);
              select(tableId);
            }}
          >
            <T>This table</T>
          </Button>
          <Button variant={all ? "secondary" : "ghost"} onClick={() => setAll(true)}>
            <T>Entire Base</T>
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status">{notice}</p>
      ) : pending.length ? (
        <p>
          <T>Revocation pending. Reopen Bottega on this device when online.</T>
        </p>
      ) : null}
      {error ? (
        <p role="alert">
          <T>Could not verify access. Try again when connected.</T>
        </p>
      ) : grants?.length === 0 ? (
        <p className="text-muted-foreground">
          <T>No active permissions</T>
        </p>
      ) : null}
      {legacy.map((item) => {
        const destination = choices.find(
          (d) => d.mini.identity.id === client.identity.id && d.projectId === item.projectId,
        );
        return (
          <div
            key={item.projectId + ":" + item.tableId}
            className="flex items-center justify-between gap-3"
          >
            <div>
              <p className="font-medium">
                {item.scratch ? gt`No project` : item.title} ·{" "}
                {baseTableLabel(catalog, item.table, resolve)}
              </p>
              <p className="text-xs text-muted-foreground">
                {item.scratch
                  ? gt`Previous access is paused. In “No project”, approve each question separately.`
                  : gt`Previous access is paused. Review the current fields to allow access again.`}
              </p>
            </div>
            {!item.scratch && destination ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  select(item.tableId);
                  choose(destinationKey(destination));
                  schedule(false);
                  setDate("today");
                }}
              >
                <T>Review access</T>
              </Button>
            ) : null}
          </div>
        );
      })}
      {grants?.map((g) => {
        const project = projects.find(
          (p) => p.environmentId === g.mini && p.id === g.projectId,
        )?.title;
        const computer = machines.find((m) => m.environmentId === g.mini)?.label;
        return (
          <div key={g.grantId} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium">
                {computer ?? gt`Other computer`} · {project ?? gt`Project`}
              </p>
              <p className="break-words text-xs text-muted-foreground">
                {all ? baseTableLabel(catalog, g.table, resolve) + " · " : ""}
                {g.scheduled ? gt`Scheduled tasks included` + " · " : ""}
                {g.expires ? new Date(g.expires).toLocaleString() : gt`Always`} ·{" "}
                <ScopeText query={g.scope} count={g.selectionCount} />
              </p>
            </div>
            <Button variant="outline" disabled={busy} onClick={() => void run(() => revoke(g))}>
              <T>Revoke</T>
            </Button>
          </div>
        );
      })}
      {choices.length && catalog.tables.length && all ? (
        <select
          aria-label={gt`Table`}
          className="rounded-md bg-muted p-2"
          value={table?.id ?? ""}
          onChange={(e) => select(e.target.value)}
        >
          {!table ? <option value="" disabled>{gt`Table`}</option> : null}
          {catalog.tables.map((t) => (
            <option value={t.id} key={t.id}>
              {baseTableLabel(catalog, t.name, resolve)}
            </option>
          ))}
        </select>
      ) : null}
      {choices.length && table ? (
        <div className="flex flex-col gap-2 border-t pt-3">
          <h3 className="font-medium">
            <T>Allow project access</T>
          </h3>
          <select
            aria-label={gt`Project`}
            className="rounded-md bg-muted p-2"
            value={recipient ? choice : ""}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">{gt`Choose a project`}</option>
            {choices.map((p) => {
              const key = destinationKey(p);
              return (
                <option key={key} value={key}>
                  {p.label} · {p.title}
                </option>
              );
            })}
          </select>
          {table.events ? (
            <select
              className="rounded-md bg-muted p-2"
              aria-label={gt`Long-term date range`}
              value={date}
              onChange={(e) => setDate(e.target.value === "all" ? "all" : "today")}
            >
              <option value="today">{gt`Only posts viewed today, each day`}</option>
              <option value="all">{gt`All past and future posts`}</option>
            </select>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>All current and future records in these fields</T>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {table.events
              ? gt`Author, account, saved text, quotes, reposts, links and completeness`
              : table.fields.map((f) => f.label).join(", ")}
          </p>
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={scheduled}
              onChange={(e) => schedule(e.target.checked)}
            />
            <T>Include current and future scheduled tasks</T>
          </label>
          <Button
            disabled={!recipient || busy || stale === catalog}
            onClick={() => void run(allow)}
          >
            <T>Always allow this project</T>
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          <T>You can ask for access in a conversation.</T>
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() =>
            void client.call<{ code: string }>({ op: "deviceCode" }).then(
              (r) => {
                setCode(r.code);
                setTimeout(() => setCode(""), 120_000);
              },
              () => setError(true),
            )
          }
        >
          <T>Show device code</T>
        </Button>
        {code ? <code className="select-all">{code}</code> : null}
      </div>
    </section>
  );
}
