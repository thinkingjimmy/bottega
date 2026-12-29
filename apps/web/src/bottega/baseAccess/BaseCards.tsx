/**
 * [INPUT]: The active thread, its authenticated task requests and this client's Space catalog.
 * [OUTPUT]: In-place read decisions, independent write reviews, recovery and source navigation.
 * [POS]: Trusted host UI. Source discovery is client-local and only runs for a pending request.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { createContext, use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { DatabaseIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { BaseDialog } from "./BaseDialog";
import {
  type BaseApprovalCard,
  type BaseQuery,
  type BaseViewScope,
  type BaseWriteDraft,
  type BaseWritePreview,
} from "@t3tools/contracts/bottega";
import {
  BaseProblem,
  isBaseProblem,
  commitWrite,
  decideAccess,
  identifySelection,
  isPostSummary,
  matchingSources,
  reconcileWrite,
  resolveReview,
  type BaseEndpoint,
  type BaseReview,
} from "@t3tools/client-runtime/bottega/base-access";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useConnectedEnvironmentIds, useEnvironments } from "~/state/environments";
import { useEnvironmentSessionId, useEnvironmentScope } from "~/state/session";
import { useBaseCandidates } from "./SpacePicker";
import { baseClient } from "./client";

type Thread = { environmentId: EnvironmentId; threadId: ThreadId };
type Props = { card: BaseApprovalCard; mini: BaseEndpoint; refresh: () => void };

const current = (c: BaseApprovalCard) => ({ requestId: c.requestId, version: c.version });
function ScopeText({ query }: { query: BaseQuery }) {
  const gt = useGT();
  const range = query.date;
  const dates =
    range === "today"
      ? gt`Today`
      : range === "yesterday"
        ? gt`Yesterday`
        : range === "last7"
          ? gt`Last 7 days`
          : range === "last30"
            ? gt`Last 30 days`
            : typeof range === "object"
              ? range.start + " – " + range.end
              : gt`All dates`;
  const filter = query.filters?.map((f) => [f.field, f.op, String(f.value)].join(" ")).join(", ");
  return (
    <span className="break-words">
      {[
        dates,
        query.dateField,
        query.search,
        filter,
        query.distinct,
        query.aggregate
          ? [
              query.aggregate.group === "@viewed" ? gt`Day viewed` : query.aggregate.group,
              query.aggregate.fn,
              query.aggregate.field,
            ]
              .filter(Boolean)
              .join(" · ")
          : isPostSummary(query)
            ? gt`Authors, handles, post text, completeness, quotes, reposts and links`
            : query.fields?.join(", "),
      ]
        .filter(Boolean)
        .join(" · ")}
    </span>
  );
}
function ReviewWrite({
  review,
  card,
  draft,
  mini,
  refresh,
}: Props & { draft: BaseWriteDraft; review: BaseReview }) {
  const gt = useGT();
  const { catalog, tableId, pro, scope } = review;
  const table = catalog.tables.find((t) => t.id === tableId)!;
  const keys = [...new Set(draft.rows.flatMap((r) => Object.keys(r.values)))];
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<BaseWritePreview>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const editable =
    table.editable &&
    pro.scopes.includes(AuthAccessWriteScope) &&
    pro.scopes.includes(AuthOrchestrationOperateScope);
  if (!editable)
    return (
      <p>
        <T>This table is read-only.</T>
      </p>
    );
  const required = table.fields.filter(
    (f) =>
      draft.operation === "insert" &&
      f.required &&
      draft.rows.some((row) => !Object.keys(row.values).some((k) => (mapping[k] ?? k) === f.name)),
  );
  const ready =
    required.every((f) => f.writable && defaults[f.name]?.trim()) &&
    keys.every((k) => table.fields.some((f) => f.writable && f.name === (mapping[k] ?? k)));
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
    } catch {
      setError(true);
    }
    setBusy(false);
    refresh();
  };
  return (
    <>
      <p>
        {draft.operation === "insert" ? gt`Add records` : gt`Update records`} · {draft.rows.length}
      </p>
      {!preview?.operationId ? (
        <>
          <div className="flex flex-wrap gap-2">
            {keys.map((k) => (
              <label className="flex items-center gap-1" key={k}>
                {k} →
                <select
                  className="max-w-40 rounded-md bg-muted p-1"
                  value={mapping[k] ?? k}
                  onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}
                >
                  <option value="">{gt`Choose column`}</option>
                  {table.fields
                    .filter((f) => f.writable && (!f.key || draft.operation === "insert"))
                    .map((f) => (
                      <option key={f.id} value={f.name}>
                        {f.label}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            {required.map((f) => (
              <label key={f.id}>
                {f.label} *
                <Input
                  value={defaults[f.name] ?? ""}
                  onChange={(e) => setDefaults({ ...defaults, [f.name]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <Button
            size="sm"
            disabled={!ready || busy}
            onClick={() =>
              void run(async () =>
                setPreview(
                  await pro.call<BaseWritePreview>({
                    op: "writePreview",
                    caller: card.caller,
                    mini: mini.identity,
                    ...current(card),
                    draft,
                    scope,
                    mapping,
                    defaults,
                    ...(card.binding?.grantId ? { grantId: card.binding.grantId } : {}),
                  }),
                ),
              )
            }
          >
            <T>Preview changes</T>
          </Button>
        </>
      ) : (
        <>
          <ol className="max-h-44 list-inside list-decimal overflow-auto">
            {preview.changes?.map((r) => (
              <li key={r.id} className="break-words">
                {r.label ? <strong className="me-2">{r.label}</strong> : null}
                {Object.entries(r.values).map(([field, v]) => (
                  <span key={field} className="me-2">
                    {field} {r.before ? String(r.before[field] ?? "") + " → " : ""}
                    {String(v ?? "")}
                  </span>
                ))}
              </li>
            ))}
          </ol>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await commitWrite(mini, pro, card, preview);
              })
            }
          >
            <T>Confirm changes</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await pro.call({ op: "cancel", operationId: preview.operationId! });
                setPreview(undefined);
              })
            }
          >
            <T>Edit</T>
          </Button>
        </>
      )}
      {error || preview?.missing.length ? (
        <p role="alert">
          <T>Check the fields and review the latest data.</T>
        </p>
      ) : null}
    </>
  );
}
function Pending({ card, mini, refresh }: Props) {
  const gt = useGT();
  const candidates = useBaseCandidates();
  const { environments } = useEnvironments();
  const connected = useConnectedEnvironmentIds();
  const navigate = useNavigate();
  const [choice, choose] = useState("");
  const [manual, setManual] = useState(false);
  const [selection, setSelection] = useState<BaseViewScope>();
  const [review, setReview] = useState<BaseReview>();
  const [scheduled, schedule] = useState(false);
  const [longTerm, adjust] = useState<BaseQuery>();
  const [verification, requireCode] = useState<string>();
  const [code, enter] = useState("");
  const [revision, reload] = useState(0);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const machines = JSON.stringify([...new Set([mini.identity.id, ...connected])]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve the opaque selection with the connected source.
  useEffect(() => {
    if (!card.selectionId) return;
    let active = true;
    void identifySelection(
      card,
      (JSON.parse(machines) as EnvironmentId[]).map((id) => () => baseClient(id)),
    ).then((v) => {
      if (active) setSelection(v);
    });
    return () => {
      active = false;
    };
  }, [machines, card]);
  const matches =
    manual && !card.selectionId && !card.binding
      ? candidates
      : matchingSources(card, candidates, selection);
  const chosen =
    matches.find((c) => c.id === choice) ??
    (!manual && matches.length === 1 ? matches[0] : undefined);
  const expected = JSON.stringify([chosen?.id, card.requestId, card.version, longTerm, revision]);
  const [resolved, setResolved] = useState("");
  const reviewSource = useEffectEvent(async () => {
    if (!chosen) throw new BaseProblem({ code: "stale" });
    return resolveReview(
      card,
      chosen,
      await baseClient(EnvironmentId.make(chosen.environmentId)),
      longTerm,
    );
  });
  const hasSource = Boolean(chosen);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Request a fresh preview from the source when the proposed scope changes.
  useEffect(() => {
    if (!hasSource) return;
    let active = true;
    void reviewSource().then(
      (next) => {
        if (active) {
          setReview(next);
          requireCode(undefined);
          setResolved(expected);
          setError(false);
        }
      },
      (e) => {
        if (active) {
          requireCode(isBaseProblem(e) ? e.code : undefined);
          setReview(undefined);
          setError(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [expected, hasSource]);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      setError(true);
    }
    setBusy(false);
    refresh();
  };
  const canOperate = mini.scopes.includes(AuthOrchestrationOperateScope);
  const show = review && resolved === expected && chosen;
  const canApprove =
    show &&
    canOperate &&
    review.pro.scopes.includes(AuthAccessWriteScope) &&
    (mini.identity.id === review.pro.identity.id ||
      card.binding ||
      mini.scopes.includes(AuthAccessWriteScope));
  const preview = review?.preview;
  const permanent = !card.caller.scratch && card.caller.origin === "user";
  return (
    <>
      <p className="font-medium">
        {[
          environments.find((e) => e.environmentId === mini.identity.id)?.label,
          card.caller.scratch ? gt`No project` : card.projectTitle,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="text-xs text-muted-foreground">{gt`Expires ${{ time: new Date(card.expires).toLocaleString() }}`}</p>
      <p className="text-xs text-muted-foreground">
        <T>The model will receive the results. They may stay in this conversation.</T>
      </p>
      {"query" in card.intent ? <p>{card.intent.purpose}</p> : null}
      {card.choices.length > 1 && !card.binding ? (
        card.choices.map((c) => (
          <Button
            disabled={!canOperate || busy}
            key={c.bindingId}
            variant="outline"
            size="sm"
            onClick={() =>
              void run(() => mini.call({ op: "choose", ...current(card), bindingId: c.bindingId }))
            }
          >
            {environments.find((e) => e.environmentId === c.pro)?.label} · {c.label} / {c.table}
          </Button>
        ))
      ) : (
        <>
          {matches.length === 1 && !manual ? (
            <p className="font-medium">{matches[0]!.label}</p>
          ) : matches.length ? (
            <select
              className="h-8 w-full max-w-md rounded-md bg-muted px-2"
              aria-label={gt`Choose data source`}
              value={choice}
              onChange={(e) => {
                choose(e.target.value);
                adjust(undefined);
              }}
            >
              <option value="">{gt`Choose data source`}</option>
              {matches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          ) : (
            <p>
              <T>Approve on a device that can manage this data.</T>
            </p>
          )}
          {!card.selectionId && !card.binding && !manual ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setManual(true);
                choose("");
              }}
            >
              <T>Choose from Space</T>
            </Button>
          ) : null}
          {show && preview ? (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>
                <T>This question</T> ·{" "}
                {[
                  preview.timeZone,
                  preview.current.days
                    ?.map((d) => d.day)
                    .filter((_, i, a) => i === 0 || i === a.length - 1)
                    .join(" – "),
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · <ScopeText query={preview.current.query} />
              </p>
              {card.binding ? (
                <p>
                  <T>Existing access</T> · <ScopeText query={card.binding.query} />
                </p>
              ) : null}
              {preview.scope.records ? (
                <p>{gt`${{ count: preview.scope.records.length }} selected records`}</p>
              ) : null}
              {permanent ? (
                <>
                  <p>
                    <T>Always allow this project</T> ·{" "}
                    <ScopeText query={preview.persistent.query} />
                  </p>
                  {!preview.scope.records &&
                  !preview.scope.query.aggregate &&
                  preview.scope.query.date ? (
                    <select
                      className="rounded-md bg-muted p-1"
                      aria-label={gt`Long-term date range`}
                      value={String(longTerm?.date ?? "original")}
                      onChange={(e) =>
                        adjust(
                          e.target.value === "original"
                            ? undefined
                            : {
                                ...preview.scope.query,
                                date: e.target.value as NonNullable<BaseQuery["date"]>,
                              },
                        )
                      }
                    >
                      <option value="original">{gt`Keep current filter`}</option>
                      <option value="last7">{gt`Last 7 days`}</option>
                      <option value="last30">{gt`Last 30 days`}</option>
                      <option value="all">{gt`All dates`}</option>
                    </select>
                  ) : null}
                  <label className="ms-2 inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={scheduled}
                      onChange={(e) => schedule(e.target.checked)}
                    />
                    <T>Include current and future scheduled tasks</T>
                  </label>
                </>
              ) : null}
            </div>
          ) : null}
          {canApprove && preview ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(() => decideAccess(mini, review.pro, card, preview, "once", false))
                }
              >
                <T>Allow once</T>
              </Button>
              {permanent ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      decideAccess(mini, review.pro, card, preview, "project", scheduled),
                    )
                  }
                >
                  <T>Always allow this project</T>
                </Button>
              ) : null}
            </div>
          ) : null}
          {show && !canApprove ? (
            <p>
              <T>Use a device with permission to manage this connection.</T>
            </p>
          ) : null}
          {show && canOperate && "operation" in card.intent ? (
            <ReviewWrite
              card={card}
              review={review}
              mini={mini}
              draft={card.intent}
              refresh={refresh}
            />
          ) : null}
        </>
      )}
      {canOperate ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => mini.call({ op: "reject", ...current(card) }))}
        >
          <T>Decline</T>
        </Button>
      ) : null}
      {!matches.length ? (
        <Button variant="ghost" size="sm" onClick={() => void navigate({ to: "/apps/space" })}>
          <T>Space</T>
        </Button>
      ) : null}
      {error && verification === "unsupported" ? (
        <p role="alert">
          <T>Update Bottega on the connected computer to use Base.</T>
        </p>
      ) : error && verification === "update_x" ? (
        <p role="alert">
          <T>Update X on the source computer to filter by viewing date.</T>
        </p>
      ) : error && chosen && (verification === "verify" || verification === "changed") ? (
        <div className="flex flex-col gap-2">
          {verification === "changed" ? (
            <T>The computer’s identity changed. Verify it before continuing.</T>
          ) : null}
          <T>Enter the device code shown in Base on the other computer.</T>
          <Input value={code} onChange={(event) => enter(event.target.value)} autoComplete="off" />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !code.trim()}
            onClick={() =>
              void run(async () => {
                await baseClient(EnvironmentId.make(chosen.environmentId), code);
                enter("");
                reload((n) => n + 1);
              })
            }
          >
            <T>Try again</T>
          </Button>
        </div>
      ) : error ? (
        <p role="alert">
          <T>Could not verify access. Try again when connected.</T>
        </p>
      ) : null}
    </>
  );
}
function Card({ card, mini, refresh }: Props) {
  const navigate = useNavigate();
  const gt = useGT();
  const [error, setError] = useState(false);
  const [showSource, openSource] = useState(false);
  const { environments } = useEnvironments();
  const { binding, state } = card;
  if (state === "ended") return null;
  const title = "query" in card.intent ? card.intent.source : card.intent.target;
  const link = () => {
    if (!binding) return;
    const environmentId = EnvironmentId.make(binding.pro);
    const target = binding.source.target;
    if (target.kind === "project") {
      openSource(true);
    } else {
      const reference = SecureRandom.uuidV4Unsafe();
      sessionStorage.setItem(
        "base-result:" + reference,
        JSON.stringify({
          source: binding.source,
          tableId: binding.tableId,
          query: binding.query,
          records: binding.records,
        }),
      );
      void navigate({
        to: "/apps/space/data/$dataId",
        params: { dataId: target.dataId },
        search: { environmentId, tableId: binding.tableId, reference },
      });
    }
  };
  if (state === "complete" && binding)
    return (
      <>
        <Button variant="ghost" size="sm" onClick={link}>
          <DatabaseIcon />
          {[
            binding.label,
            binding.table === "x_history" ? gt`Posts` : binding.table,
            environments.find((m) => m.environmentId === binding.pro)?.label,
            typeof binding.query.date === "object" ? binding.query.date.start : null,
            binding.timeZone,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Button>
        {showSource ? (
          <BaseDialog
            environmentId={EnvironmentId.make(binding.pro)}
            target={binding.source.target}
            tableId={binding.tableId}
            result={binding}
            close={() => openSource(false)}
          />
        ) : null}
      </>
    );
  const write = state === "writing";
  const recover = async () => {
    try {
      if (write && card.attemptId) {
        const pro = card.targetPro ?? binding?.pro;
        if (!pro) {
          setError(true);
          return;
        }
        await reconcileWrite(mini, await baseClient(EnvironmentId.make(pro)), card);
      } else await mini.call({ op: "retry", ...current(card) });
      refresh();
    } catch {
      setError(true);
    }
  };
  return (
    <section className="mx-auto max-h-[45vh] w-full max-w-3xl space-y-2 overflow-auto rounded-xl bg-muted/50 p-3 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <DatabaseIcon className="size-4" />
        {title}
      </div>
      {state === "pending" ? (
        <>
          {"operation" in card.intent && card.version > 1 ? (
            <p role="status">
              <T>Review the latest data before confirming again.</T>
            </p>
          ) : null}
          <Pending card={card} mini={mini} refresh={refresh} />
        </>
      ) : (
        <>
          <span className="me-2">
            {state === "committed"
              ? gt`Changes saved`
              : state === "cancelled"
                ? gt`Cancelled`
                : state === "denied"
                  ? gt`Declined`
                  : state === "unsupported"
                    ? gt`Update Bottega on the connected computer to use Base.`
                    : state === "update_x"
                      ? gt`Update X on the source computer to filter by viewing date.`
                      : state === "partial"
                        ? gt`Partial results`
                        : state === "retry"
                          ? gt`Source unavailable`
                          : state === "approved"
                            ? gt`Allowed`
                            : gt`Checking decision…`}
          </span>
          {["confirming", "retry", "partial", "writing", "unsupported", "update_x"].includes(
            state,
          ) ? (
            <Button size="sm" variant="outline" onClick={() => void recover()}>
              <T>Check again</T>
            </Button>
          ) : null}
        </>
      )}
      {error ? (
        <p role="alert">
          <T>Could not verify access. Try again when connected.</T>
        </p>
      ) : null}
    </section>
  );
}
const BaseContext = createContext<Props[] | undefined>(undefined);
export function BaseStatus({ id }: { id: string }) {
  const cards = use(BaseContext);
  const gt = useGT();
  const request = id.split(":")[1];
  const row = cards?.find((c) => c.card.requestId === request);
  if (!row) return <span className="text-xs text-muted-foreground">{gt`Base`}</span>;
  return <Card {...row} />;
}
export function BaseSources({ id }: { id: string }) {
  const cards = use(BaseContext);
  return cards
    ?.filter(
      ({ card }) =>
        card.messageId === id &&
        (card.state === "complete" || card.state === "committed") &&
        !card.attemptId,
    )
    .map((props) => <Card key={props.card.requestId} {...props} />);
}
export function BaseCards() {
  const cards = use(BaseContext)?.filter(
    ({ card }) => !["complete", "ended", "committed", "cancelled", "denied"].includes(card.state),
  );
  if (!cards?.length) return null;
  return (
    <div className="mx-auto flex max-h-[45vh] w-full max-w-3xl flex-col items-start gap-1 overflow-auto px-3">
      {cards.map((props) => (
        <Card key={props.card.requestId + ":" + props.card.version} {...props} />
      ))}
    </div>
  );
}
export function BaseProvider({
  thread,
  children,
}: {
  thread: Thread | null | undefined;
  children: ReactNode;
}) {
  return thread ? <ConnectedCards thread={thread}>{children}</ConnectedCards> : children;
}
function ConnectedCards({ thread, children }: { thread: Thread; children: ReactNode }) {
  const session = useEnvironmentSessionId(thread.environmentId);
  const allowed = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    cards: BaseApprovalCard[];
    mini: BaseEndpoint;
  }>();
  const [revision, refresh] = useState(0);
  const key = JSON.stringify([thread.environmentId, thread.threadId, session]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribe to the thread’s pending decisions while the client is active.
  useEffect(() => {
    if (!session) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let mini: BaseEndpoint | undefined;
    const refreshCards = async () => {
      try {
        if (document.hidden) return;
        if (!mini) mini = await baseClient(thread.environmentId);
        const cards = await mini.call<BaseApprovalCard[]>({
          op: "requests",
          threadId: thread.threadId,
        });
        if (alive)
          setResult((last) =>
            last?.key === key &&
            last.revision === revision &&
            JSON.stringify(last.cards) === JSON.stringify(cards)
              ? last
              : { key, revision, cards, mini: mini! },
          );
      } catch {
        mini = undefined;
        if (alive) setResult(undefined);
      }
    };
    const update = async () => {
      await refreshCards();
      if (alive) timer = setTimeout(() => void update(), allowed ? 3500 : 12000);
    };
    void update();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, session, allowed, thread.environmentId, thread.threadId, revision]);
  const entries =
    result?.key === key
      ? result.cards.map((card) => ({
          card,
          mini: result.mini,
          refresh: () => refresh((v) => v + 1),
        }))
      : undefined;
  return <BaseContext value={entries}>{children}</BaseContext>;
}
