/**
 * [INPUT]: The active thread and this device's authorized Space catalogs.
 * [OUTPUT]: In-conversation read scopes, write previews, recovery and source links.
 * [POS]: Native decisions use the same task and source protocol as desktop and web.
 * [PROTOCOL]: Update this header when making changes.
 */

import { xTableLabel } from "@t3tools/client-runtime/bottega/base-access";
import { useNavigation } from "@react-navigation/native";
import {
  BaseProblem,
  isBaseProblem,
  commitWrite,
  decideAccess,
  describeBasePeriod,
  identifySelection,
  completedBaseSources,
  listBaseCards,
  distinguishBaseSources,
  matchingSources,
  reconcileWrite,
  resolveReview,
  type BaseEndpoint,
  type BaseReview,
} from "@t3tools/client-runtime/bottega/base-access";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type BaseApprovalCard,
  type BaseQuery,
  type BaseViewScope,
  type BaseWriteDraft,
  type BaseWritePreview,
} from "@t3tools/contracts/bottega";
import { useGT, useMessages } from "gt-react-native";
import { ScopeText } from "./ScopeText";
import { createContext, use, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { AppState, ScrollView, Switch, TextInput, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { useEnvironments } from "../../../state/environments";
import { useEnvironmentSessionId } from "../../../state/session";
import { openSettings } from "../../settings/settings-navigation";
import { useNativeBaseCandidates } from "./NativeSpacePicker";

import { BaseAction } from "./NativeBasePage";
import { mobileBaseClient } from "./BaseKeyHost";

type Props = { mini: BaseEndpoint; card: BaseApprovalCard; refresh: () => void };
type Runner = { busy: boolean; run: (f: () => Promise<unknown>) => void };
const version = (c: BaseApprovalCard) => ({ requestId: c.requestId, version: c.version });
function WriteReview({
  card,
  review,
  mini,
  run,
  busy,
  draft,
}: Props & Runner & { draft: BaseWriteDraft; review: BaseReview }) {
  const gt = useGT();
  const { scope, pro, catalog, tableId } = review;
  const [mapping, map] = useState<Record<string, string>>({});
  const [defaults, fill] = useState<Record<string, string>>({});
  const [preview, set] = useState<BaseWritePreview>();
  const table = catalog.tables.find((t) => t.id === tableId)!;
  if (
    !table.editable ||
    !pro.scopes.includes(AuthOrchestrationOperateScope) ||
    !pro.scopes.includes(AuthAccessWriteScope)
  )
    return <AppText>{gt`This table is read-only.`}</AppText>;
  const keys = [...new Set(draft.rows.flatMap((row) => Object.keys(row.values)))];
  const required = table.fields.filter(
    (f) =>
      draft.operation === "insert" &&
      f.required &&
      draft.rows.some((row) => !Object.keys(row.values).some((k) => (mapping[k] ?? k) === f.name)),
  );
  const ready =
    keys.every((k) => table.fields.some((f) => f.writable && f.name === (mapping[k] ?? k))) &&
    required.every((f) => f.writable && defaults[f.name]?.trim());
  return (
    <View className="gap-2">
      <AppText>
        {draft.operation === "insert" ? gt`Add records` : gt`Update records`} · {draft.rows.length}
      </AppText>
      {preview?.operationId ? (
        <>
          {preview.changes?.map((r) => (
            <AppText key={r.id}>
              {r.label ? r.label + " · " : null}
              {Object.entries(r.values)
                .map(([k, v]) =>
                  [k, r.before ? String(r.before[k] ?? "") + " → " : "", String(v ?? "")].join(" "),
                )
                .join(" · ")}
            </AppText>
          ))}
          <BaseAction
            disabled={busy}
            label={gt`Confirm changes`}
            onPress={() => run(() => commitWrite(mini, pro, card, preview))}
          />
          <BaseAction
            disabled={busy}
            label={gt`Edit`}
            onPress={() =>
              run(async () => {
                await pro.call({ op: "cancel", operationId: preview.operationId! });
                set(undefined);
              })
            }
          />
        </>
      ) : (
        <>
          {keys.map((k) => (
            <View key={k}>
              <AppText>
                {k} → {mapping[k] ?? k}
              </AppText>
              <ScrollView horizontal contentContainerClassName="gap-1">
                {table.fields
                  .filter((f) => f.writable && (!f.key || draft.operation === "insert"))
                  .map((f) => (
                    <BaseAction
                      key={f.id}
                      label={f.label}
                      onPress={() => map({ ...mapping, [k]: f.name })}
                    />
                  ))}
              </ScrollView>
            </View>
          ))}
          {required.map((f) => (
            <TextInput
              key={f.id}
              accessibilityLabel={f.label}
              placeholder={f.label + " *"}
              value={defaults[f.name] ?? ""}
              onChangeText={(value) => fill({ ...defaults, [f.name]: value })}
              className="min-h-11 rounded-xl bg-subtle px-3 text-foreground"
            />
          ))}
          <BaseAction
            disabled={!ready || busy}
            label={gt`Preview changes`}
            onPress={() =>
              run(async () =>
                set(
                  await pro.call<BaseWritePreview>({
                    op: "writePreview",
                    mini: mini.identity,
                    caller: card.caller,
                    ...version(card),
                    draft,
                    scope,
                    mapping,
                    defaults,
                    ...(card.binding?.grantId ? { grantId: card.binding.grantId } : {}),
                  }),
                ),
              )
            }
          />
          {preview?.missing.length ? (
            <AppText>{gt`Check the fields and review the latest data.`}</AppText>
          ) : null}
        </>
      )}
    </View>
  );
}
function Request(props: Props & Runner) {
  const { mini, card, run, busy } = props;
  const navigation = useNavigation();
  const tableMessage = useMessages();
  const gt = useGT();
  const { environments } = useEnvironments();
  const device = (id: string) => environments.find((e) => e.environmentId === id)?.label;
  const sources = useNativeBaseCandidates();
  const [selection, select] = useState<BaseViewScope>();
  const [choice, choose] = useState("");
  const [manual, showAll] = useState(false);
  const [scheduled, schedule] = useState(false);
  const [longTerm, adjust] = useState<BaseQuery>();
  const [review, setReview] = useState<{ key: string; review: BaseReview }>();
  const [issue, fail] = useState("");
  const [code, setCode] = useState("");
  const [revision, retry] = useState(0);
  const machines = JSON.stringify({
    ids: [...new Set(sources.map((c) => c.environmentId))],
    revision,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve the opaque selection with the connected source.
  useEffect(() => {
    if (!card.selectionId) return;
    let active = true;
    void identifySelection(
      card,
      (JSON.parse(machines) as { ids: EnvironmentId[] }).ids.map(
        (id) => () => mobileBaseClient(id),
      ),
    ).then((value) => {
      if (active) select(value);
    });
    return () => {
      active = false;
    };
  }, [machines, card]);
  const kinds = { appData: gt`App`, project: gt`Project` };
  const matches = distinguishBaseSources(
    manual && !card.selectionId && !card.binding
      ? sources
      : matchingSources(card, sources, selection),
    kinds,
  );
  const selected =
    matches.find((m) => m.id === choice) ??
    (!manual && matches.length === 1 ? matches[0] : undefined);
  const key = JSON.stringify([selected?.id, card.requestId, card.version, longTerm, revision]);
  const reviewSource = useEffectEvent(async () => {
    if (!selected) throw new BaseProblem({ code: "stale" });
    return resolveReview(
      card,
      selected,
      await mobileBaseClient(EnvironmentId.make(selected.environmentId)),
      mini,
      longTerm,
    );
  });
  const hasSource = Boolean(selected);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Request a fresh preview from the source when the proposed scope changes.
  useEffect(() => {
    if (!hasSource) return;
    let alive = true;
    void reviewSource().then(
      (value) => {
        if (alive) {
          setReview({ key, review: value });
          fail("");
        }
      },
      (e) => {
        if (alive) fail(isBaseProblem(e) ? e.code : "offline");
      },
    );
    return () => {
      alive = false;
    };
  }, [key, hasSource]);
  const active = review?.key === key ? review.review : undefined;
  const preview = active?.preview;
  const canOperate = mini.scopes.includes(AuthOrchestrationOperateScope);
  const approve =
    active &&
    canOperate &&
    active.pro.scopes.includes(AuthAccessWriteScope) &&
    (mini.identity.id === active.pro.identity.id ||
      card.binding ||
      mini.scopes.includes(AuthAccessWriteScope));
  const permanent = !card.caller.scratch && card.caller.origin === "user";
  return (
    <>
      <AppText className="font-t3-medium">
        {[device(mini.identity.id), card.caller.scratch ? gt`No project` : card.projectTitle]
          .filter(Boolean)
          .join(" · ")}
      </AppText>
      {"query" in card.intent ? <AppText>{card.intent.purpose}</AppText> : null}
      <AppText className="text-xs text-foreground-muted">{gt`Expires ${{ time: new Date(card.expires).toLocaleString() }}`}</AppText>
      <AppText className="text-xs text-foreground-muted">{gt`The model will receive the results. They may stay in this conversation.`}</AppText>
      {card.choices.length > 0 && !card.binding ? (
        distinguishBaseSources(card.choices, kinds).map((c) => (
          <BaseAction
            key={c.bindingId}
            disabled={busy || !canOperate}
            label={[
              device(c.pro),
              c.label,
              c.xTable ? xTableLabel(c.table, tableMessage) : c.table,
              c.covered ? gt`Existing access` : gt`Review access`,
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={() =>
              run(() => mini.call({ op: "choose", ...version(card), bindingId: c.bindingId }))
            }
          />
        ))
      ) : (
        <>
          {selected ? <AppText className="font-t3-medium">{selected.label}</AppText> : null}
          {matches.length > 1 || manual
            ? matches.map((m) => (
                <BaseAction
                  key={m.id}
                  label={m.label}
                  onPress={() => {
                    choose(m.id);
                    adjust(undefined);
                  }}
                />
              ))
            : null}
          {!matches.length ? (
            <>
              <AppText>{gt`Approve on a device that can manage this data.`}</AppText>
              {canOperate ? (
                <BaseAction
                  label={gt`Connect a computer`}
                  onPress={() => openSettings(navigation, "SettingsEnvironmentNew")}
                />
              ) : null}
            </>
          ) : null}
          {!card.selectionId && !card.binding && !manual ? (
            <BaseAction label={gt`Choose from Space`} onPress={() => showAll(true)} />
          ) : null}
          {active && preview ? (
            <>
              <AppText>
                {gt`This question`} · {describeBasePeriod(preview)}
              </AppText>
              <ScopeText query={preview.current.query} count={preview.scope.records?.length} />
              {card.binding ? (
                <>
                  <AppText>{gt`Existing access`}</AppText>
                  <ScopeText query={card.binding.query} />
                </>
              ) : null}
              {permanent ? (
                <>
                  <AppText>{gt`Always allow this project`}</AppText>
                  <ScopeText query={preview.persistent.query} />
                  {!preview.scope.records &&
                  !preview.scope.query.aggregate &&
                  preview.scope.query.date ? (
                    <BaseAction
                      label={longTerm ? gt`Keep current filter` : gt`All dates`}
                      onPress={() =>
                        adjust(longTerm ? undefined : { ...preview.scope.query, date: "all" })
                      }
                    />
                  ) : null}
                  <View className="flex-row items-center justify-between">
                    <AppText className="flex-1">{gt`Include current and future scheduled tasks`}</AppText>
                    <Switch
                      accessibilityLabel={gt`Include current and future scheduled tasks`}
                      value={scheduled}
                      onValueChange={schedule}
                    />
                  </View>
                </>
              ) : null}
              {approve ? (
                <View className="flex-row flex-wrap gap-2">
                  <BaseAction
                    disabled={busy}
                    label={gt`Allow once`}
                    onPress={() =>
                      run(() => decideAccess(mini, active.pro, card, preview, "once", false))
                    }
                  />
                  {permanent ? (
                    <BaseAction
                      disabled={busy}
                      label={gt`Always allow this project`}
                      onPress={() =>
                        run(() =>
                          decideAccess(mini, active.pro, card, preview, "project", scheduled),
                        )
                      }
                    />
                  ) : null}
                </View>
              ) : (
                <AppText>{gt`Use a device with permission to manage this connection.`}</AppText>
              )}
            </>
          ) : null}
          {active && active.draft && canOperate ? (
            <WriteReview key={key} {...props} review={active} draft={active.draft} />
          ) : null}
          {(issue === "verify" || issue === "changed") && selected ? (
            <>
              <TextInput
                className="min-h-11 rounded-xl bg-subtle px-3 text-foreground"
                placeholder={gt`Device code`}
                value={code}
                autoCorrect={false}
                autoCapitalize="none"
                onChangeText={setCode}
              />
              <BaseAction
                label={gt`Verify`}
                onPress={() =>
                  run(async () => {
                    await mobileBaseClient(EnvironmentId.make(selected.environmentId), code);
                    setCode("");
                    retry((n) => n + 1);
                  })
                }
              />
            </>
          ) : issue ? (
            <AppText>
              {issue === "unsupported"
                ? gt`Update Bottega on the connected computer to use Base.`
                : issue === "update_x"
                  ? gt`Update X on the source computer to filter by viewing date.`
                  : gt`Could not verify access. Try again when connected.`}
            </AppText>
          ) : null}
        </>
      )}
      {canOperate ? (
        <BaseAction
          disabled={busy}
          label={"operation" in card.intent ? gt`Cancel` : gt`Decline`}
          onPress={() => run(() => mini.call({ op: "reject", ...version(card) }))}
        />
      ) : null}
    </>
  );
}
function Card({ mini, card, refresh }: Props) {
  const tableMessage = useMessages();
  const gt = useGT();
  const navigation = useNavigation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { environments } = useEnvironments();
  const { state, binding } = card;
  const run = (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    void f()
      .catch(() => setError(true))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };
  if (state === "complete" && binding)
    return (
      <BaseAction
        label={[
          binding.label,
          binding.xTable ? xTableLabel(binding.table, tableMessage) : binding.table,
          environments.find((m) => m.environmentId === binding.pro)?.label,
          typeof binding.query.date === "object" ? binding.query.date.start : null,
          binding.timeZone,
        ]
          .filter(Boolean)
          .join(" · ")}
        onPress={() => {
          const environmentId = EnvironmentId.make(binding.pro);
          const target = binding.source.target;
          navigation.navigate("BottegaAppData", {
            environmentId,
            ...(target.kind === "appData"
              ? { dataId: target.dataId }
              : { projectId: target.projectId }),
            tableId: binding.tableId,
            title: binding.xTable ? xTableLabel(binding.table, tableMessage) : binding.table,
            result: {
              source: binding.source,
              tableId: binding.tableId,
              query: binding.query,
              ...(binding.records ? { records: binding.records } : {}),
            },
          });
        }}
      />
    );
  const again = async () => {
    if (state === "writing") {
      const host = card.targetPro ?? binding?.pro;
      if (!host) throw new BaseProblem({ code: "offline" });
      return reconcileWrite(mini, await mobileBaseClient(EnvironmentId.make(host)), card);
    }
    return mini.call({ op: "retry", ...version(card) });
  };
  return (
    <View className="gap-2 rounded-2xl border border-border bg-surface p-3">
      <AppText className="font-t3-medium">
        {"query" in card.intent ? card.intent.source : card.intent.target}
      </AppText>
      {state === "pending" ? (
        <>
          {"operation" in card.intent && card.version > 1 ? (
            <AppText>{gt`Review the latest data before confirming again.`}</AppText>
          ) : null}
          <Request {...{ mini, card, refresh, busy, run }} />
        </>
      ) : (
        <AppText>
          {state === "unsupported"
            ? gt`Update Bottega on the connected computer to use Base.`
            : state === "update_x"
              ? gt`Update X on the source computer to filter by viewing date.`
              : state === "partial"
                ? gt`Partial results`
                : state === "suspended"
                  ? gt`This access has ended.`
                  : state === "retry"
                    ? gt`Source unavailable`
                    : state === "approved"
                      ? gt`Allowed`
                      : gt`Checking decision…`}
        </AppText>
      )}
      {["retry", "writing", "partial", "confirming", "unsupported", "update_x"].includes(state) ? (
        <BaseAction label={gt`Check again`} disabled={busy} onPress={() => run(again)} />
      ) : null}
      {error ? <AppText>{gt`Could not verify access. Try again when connected.`}</AppText> : null}
    </View>
  );
}
const CardsContext = createContext<
  { cards: BaseApprovalCard[]; mini: BaseEndpoint; refresh: () => void } | undefined
>(undefined);
export function NativeBaseProvider({
  children,
  enabled,
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  children: ReactNode;
  enabled: boolean;
}) {
  const session = useEnvironmentSessionId(environmentId);
  const [revision, refresh] = useState(0);
  const key = JSON.stringify([environmentId, threadId, session]);
  const [state, set] = useState<{
    key: string;
    revision: number;
    mini: BaseEndpoint;
    cards: BaseApprovalCard[];
  }>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribe to the thread’s pending decisions while the client is active.
  useEffect(() => {
    if (!session || !enabled) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let mini: BaseEndpoint | undefined;
    const refreshCards = async () => {
      try {
        if (AppState.currentState !== "active") return;
        if (!mini) mini = await mobileBaseClient(environmentId);
        const cards = await listBaseCards(mini, threadId);
        if (active)
          set((prev) =>
            prev?.key === key &&
            prev.revision === revision &&
            JSON.stringify(prev.cards) === JSON.stringify(cards)
              ? prev
              : { key, revision, mini: mini!, cards },
          );
      } catch {
        mini = undefined;
        // Keep the last verified cards while this session reconnects.
      }
    };
    const update = async () => {
      await refreshCards();
      if (active) timer = setTimeout(() => void update(), 4000);
    };
    void update();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, environmentId, session, threadId, revision, enabled]);
  const value =
    enabled && state?.key === key
      ? { mini: state.mini, cards: state.cards, refresh: () => refresh((n) => n + 1) }
      : undefined;
  return <CardsContext value={value}>{children}</CardsContext>;
}

export function NativeBaseSources({ messageId }: { messageId: string }) {
  const state = use(CardsContext);
  if (!state) return null;
  return completedBaseSources(state.cards, messageId).map((card) => (
    <Card key={card.requestId} card={card} mini={state.mini} refresh={state.refresh} />
  ));
}

export function NativeBaseCards() {
  const state = use(CardsContext);
  if (!state) return null;
  const active = state.cards.filter(
    (c) => !["ended", "denied", "cancelled", "committed", "complete"].includes(c.state),
  );
  if (!active.length) return null;
  return (
    <ScrollView
      style={{ maxHeight: 300 }}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-1 px-3"
    >
      {active.map((card) => (
        <Card
          key={card.requestId + ":" + card.version}
          mini={state.mini}
          card={card}
          refresh={state.refresh}
        />
      ))}
    </ScrollView>
  );
}
