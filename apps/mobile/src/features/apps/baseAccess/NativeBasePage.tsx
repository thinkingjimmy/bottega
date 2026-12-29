/**
 * [INPUT]: One Space location, local settings and the signed Base endpoint for its host.
 * [OUTPUT]: A shared table, saved views, scoped question drafts and permission management.
 * [POS]: Native trusted host for the independent Base document. It never runs the external App.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveBaseDockSelectionLabel } from "../BaseNativeDock.labels";
import { ScopeText } from "./ScopeText";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  BaseProblem,
  baseConversationChoices,
  baseTableLabel,
  baseDocumentKey,
  isBaseProblem,
  frameReply,
  makeBaseBridge,
  referenceSelection,
  type BaseEndpoint,
} from "@t3tools/client-runtime/bottega/base-access";
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import {
  authorizeProject,
  destinationKey,
  destinations,
  needsGrantRefresh,
  pendingRevocations,
  revokeGrant,
  type Destination,
} from "@t3tools/client-runtime/bottega/base-management";
import { EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  BaseCatalog,
  BasePermissions,
  BaseGrantInfo,
} from "@t3tools/contracts/bottega";
import { table } from "@t3tools/mobile-base";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { LegendList } from "@legendapp/list/react-native";
import { NativeScrollView } from "../../../native/NativeScrollViewMarker";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { AppText } from "../../../components/ui/AppText";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { scopedThreadKey } from "../../../lib/scopedEntities";
import { useProjects, useThreadShells } from "../../../state/entities";
import { useEnvironments } from "../../../state/environments";
import { useHardwareBack } from "../../../lib/backHandler";
import { useEnvironmentScope } from "../../../state/session";
import { appendComposerDraftText } from "../../../state/use-composer-drafts";
import { selectWorkspaceDetail } from "../../layout/workspace/workspace-detail-selection";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { mobileApps } from "../mobileApps";
import { SettingsAppBar } from "../settings/SettingsAppBar";
import type { SpaceAppDataRouteParams } from "../space/SpaceAppDataRouteScreen";
import { deviceViews, mobileBaseClient } from "./BaseKeyHost";

type Props = SpaceAppDataRouteParams & {
  initialChoice: string | undefined;
  manage: (selected: string | undefined) => void;
};
type Loaded = { endpoint: BaseEndpoint; catalog: BaseCatalog; tableId?: string | undefined };
const localOrigin = "https://table.localhost/";
const source = { html: table, baseUrl: localOrigin };
export function BaseAction({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      className="min-h-11 justify-center rounded-xl bg-subtle px-3 py-2 active:opacity-60"
      style={disabled ? { opacity: 0.5 } : undefined}
    >
      <AppText className="text-sm font-t3-medium text-foreground">{label}</AppText>
    </Pressable>
  );
}
function AppChanges({
  host,
  dataId,
  refresh,
}: {
  host: EnvironmentId;
  dataId: AppDataId;
  refresh: () => void;
}) {
  const change = useAtomValue(
    mobileApps.appDataChanges({ environmentId: host, input: { dataId, tables: [] } }),
  );
  const onChange = useEffectEvent(refresh);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Forward source notifications to the isolated grid.
  useEffect(() => {
    if (AsyncResult.isSuccess(change)) onChange();
  }, [change]);
  return null;
}
function Table({
  loaded,
  result,
  ask,
}: {
  loaded: Loaded;
  result: Props["result"];
  ask: (selection: string, count: number) => void;
}) {
  const locale = useLocale();
  const { themeAppearance: theme } = useAppearancePreferences();
  const ref = useRef<WebView<object>>(null);
  const gt = useGT();
  const [state, setState] = useState("opening");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bound the wait for the WebView startup message.
  useEffect(() => {
    if (state !== "opening") return;
    const timer = setTimeout(() => setState("failed"), 35000);
    return () => clearTimeout(timer);
  }, [state]);
  const { catalog, endpoint, tableId } = loaded;
  const target = catalog.source.target;
  const dataId = target.kind === "appData" ? target.dataId : null;
  const bridge = useMemo(
    () =>
      makeBaseBridge({
        endpoint,
        catalog,
        tableId: tableId!,
        store: deviceViews,
        locale,
        theme,
        query: result?.query,
        records: result?.records,
        ask: async (id, n) => ask(id, n),
      }),
    [endpoint, catalog, tableId, locale, theme, result, ask],
  );

  const post = (data: unknown) =>
    ref.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent("message",{data:JSON.parse(${JSON.stringify(JSON.stringify(data))})}));true;`,
    );

  const receive = (event: WebViewMessageEvent) => {
    let message: unknown;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message && typeof message === "object" && "type" in message) {
      if (message.type === "base-view:failed") setState("failed");
      if (message.type === "base-view:ready") setState("ready");
    }
    frameReply(bridge, message, post);
  };
  if (state === "failed")
    return (
      <View className="gap-2 p-4">
        <AppText>{gt`Base could not open this table.`}</AppText>
        <BaseAction label={gt`Try again`} onPress={() => setState("opening")} />
      </View>
    );
  return (
    <>
      {dataId ? (
        <AppChanges
          host={EnvironmentId.make(catalog.source.environmentId)}
          dataId={dataId}
          refresh={() => post({ type: "base-view:refresh" })}
        />
      ) : null}
      <WebView<object>
        onError={() => setState("failed")}
        key={theme + locale + tableId}
        ref={ref}
        source={source}
        onMessage={receive}
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(req) => req.url === localOrigin || req.url === "about:blank"}
        allowFileAccess={false}
        javaScriptCanOpenWindowsAutomatically={false}
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        setSupportMultipleWindows={false}
        automaticallyAdjustContentInsets={false}
        incognito
      />
    </>
  );
}

function Access({ loaded, onStale }: { loaded: Loaded; onStale: () => void }) {
  const gt = useGT();
  const { environments } = useEnvironments();
  const [access, setGrants] = useState<{ key: string } & BasePermissions>();
  const [error, setError] = useState(false);
  const [rev, refresh] = useState(0);
  const [all, setAll] = useState(false);
  const { endpoint, catalog, tableId } = loaded;
  const resolve = useMessages();
  const [choices, setChoices] = useState<Destination[]>([]);
  const [choice, choose] = useState("");
  const recipient = choices.find((p) => destinationKey(p) === choice);
  const [stale, setStale] = useState<BaseCatalog>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [scheduled, schedule] = useState(false);
  const [history, setHistory] = useState(false);
  const [code, setCode] = useState("");
  const hosts = JSON.stringify(environments.map((m) => [m.environmentId, m.label]));
  const [reviewId, setReviewId] = useState<string>();
  const table = catalog.tables.find((t) => t.id === (all && reviewId ? reviewId : tableId));
  const grantKey = JSON.stringify([catalog.source.sourceId, tableId, all, rev]);
  const grants = access?.key === grantKey ? access.rows : undefined;
  const legacy = access?.key === grantKey ? access.legacy : [];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resolve eligible recipients and pending revocations on the connected hosts.
  useEffect(() => {
    let alive = true;
    const machines = JSON.parse(hosts) as [EnvironmentId, string][];
    const target = catalog.source.target;
    void destinations(
      machines.map(([id, label]) => ({ label, open: () => mobileBaseClient(id) })),
    ).then((items) => {
      if (alive)
        setChoices(
          items.filter(
            (d) =>
              !(
                target.kind === "project" &&
                d.mini.identity.id === catalog.source.environmentId &&
                target.projectId === d.projectId
              ),
          ),
        );
    });
    void pendingRevocations(deviceViews, endpoint).then(
      (ids) => {
        if (alive && ids.length)
          setNotice(gt`Revocation pending. Reopen Bottega on this device when online.`);
      },
      () => {
        if (alive) setError(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [hosts, catalog, endpoint, gt]);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError(false);
    try {
      await work();
      refresh((n) => n + 1);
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
    const state = await revokeGrant(deviceViews, endpoint, g, profile, (id) =>
      mobileBaseClient(EnvironmentId.make(id)),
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
    await authorizeProject(
      endpoint,
      recipient,
      catalog,
      table.id,
      table.events ? { date: history ? "all" : "today" } : {},
      scheduled,
    );
    choose("");
    schedule(false);
    setNotice(gt`Project access granted`);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read the current table or database grants from the source after changes.
  useEffect(() => {
    let alive = true;
    void endpoint
      .call<BasePermissions>({
        op: "grants",
        review: true,
        source: catalog.source,
        ...(!tableId || all ? {} : { tableId }),
      })
      .then(
        (rows) => {
          if (alive) {
            setGrants({ key: grantKey, ...rows });
            setError(false);
          }
        },
        () => {
          if (alive) setError(true);
        },
      );
    return () => {
      alive = false;
    };
  }, [endpoint, catalog, grantKey, all, tableId]);
  return (
    <ScrollView contentContainerClassName="gap-3 p-4">
      {tableId ? (
        <BaseAction label={all ? gt`This table` : gt`Entire Base`} onPress={() => setAll(!all)} />
      ) : null}
      {notice ? <AppText>{notice}</AppText> : null}
      {!grants?.length && grants ? <AppText>{gt`No active permissions`}</AppText> : null}
      {legacy.map((item) => {
        const destination = choices.find(
          (d) => d.mini.identity.id === endpoint.identity.id && d.projectId === item.projectId,
        );
        return (
          <View key={item.projectId + ":" + item.tableId} className="gap-2">
            <AppText className="font-t3-medium">
              {item.scratch ? gt`No project` : item.title} ·{" "}
              {baseTableLabel(catalog, item.table, resolve)}
            </AppText>
            <AppText className="text-sm text-foreground-muted">
              {item.scratch
                ? gt`Previous access is paused. In “No project”, approve each question separately.`
                : gt`Previous access is paused. Review the current fields to allow access again.`}
            </AppText>
            {!item.scratch && destination ? (
              <BaseAction
                label={gt`Review access`}
                disabled={busy}
                onPress={() => {
                  setReviewId(item.tableId);
                  choose(destinationKey(destination));
                  schedule(false);
                  setHistory(false);
                }}
              />
            ) : null}
          </View>
        );
      })}
      {grants?.map((g) => (
        <View key={g.grantId} className="gap-2">
          <AppText>
            {[
              environments.find((e) => e.environmentId === g.mini)?.label ?? gt`Other computer`,
              choices.find((c) => c.mini.identity.id === g.mini && c.projectId === g.projectId)
                ?.title,
              all ? baseTableLabel(catalog, g.table, resolve) : null,
              g.scheduled ? gt`Scheduled tasks included` : null,
            ]
              .filter(Boolean)
              .join(" · ")}{" "}
            · {g.expires ? new Date(g.expires).toLocaleString() : gt`Always`}
          </AppText>
          <ScopeText query={g.scope} count={g.selectionCount} />
          <BaseAction
            label={gt`Revoke`}
            disabled={busy}
            onPress={() => void run(() => revoke(g))}
          />
        </View>
      ))}
      {table && choices.length ? (
        <View className="gap-2">
          <AppText className="font-t3-medium">
            {gt`Allow project access`} · {baseTableLabel(catalog, table.name, resolve)}
          </AppText>
          {choices.map((c) => (
            <BaseAction
              key={destinationKey(c)}
              label={(c === recipient ? "✓ " : "") + c.label + " · " + c.title}
              onPress={() => choose(destinationKey(c))}
            />
          ))}
          {recipient ? (
            <>
              {table.events ? (
                <BaseAction
                  label={
                    history ? gt`All past and future posts` : gt`Only posts viewed today, each day`
                  }
                  onPress={() => setHistory(!history)}
                />
              ) : (
                <AppText>{gt`All current and future records in these fields`}</AppText>
              )}
              <AppText>
                {table.events
                  ? gt`Author, account, saved text, quotes, reposts, links and completeness`
                  : table.fields.map((f) => f.label).join(", ")}
              </AppText>
              <BaseAction
                label={(scheduled ? "✓ " : "") + gt`Include current and future scheduled tasks`}
                onPress={() => schedule(!scheduled)}
              />
              <BaseAction
                label={gt`Always allow this project`}
                disabled={busy || stale === catalog}
                onPress={() => void run(allow)}
              />
            </>
          ) : null}
        </View>
      ) : (
        <AppText>{gt`You can ask for access in a conversation.`}</AppText>
      )}
      <BaseAction
        label={gt`Show device code`}
        onPress={() =>
          void run(async () => {
            setCode((await endpoint.call<{ code: string }>({ op: "deviceCode" })).code);
            setTimeout(() => setCode(""), 120_000);
          })
        }
      />
      {code ? <AppText>{code}</AppText> : null}
      {error ? <AppText>{gt`Could not verify access. Try again when connected.`}</AppText> : null}
    </ScrollView>
  );
}
export function BaseConversations({
  endpoint,
  catalog,
  tableId,
  selectionId,
  count,
  close,
}: {
  endpoint: BaseEndpoint;
  catalog: BaseCatalog;
  tableId: string;
  selectionId: string;
  count: number;
  close: () => void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const shells = useThreadShells();
  const [search, setSearch] = useState("");
  const { environments } = useEnvironments();
  const projects = useProjects();
  const threads = useMemo(
    () =>
      baseConversationChoices(shells, projects, environments, search, {
        newThread: gt`New thread`,
        noProject: gt`No project`,
      }),
    [shells, projects, environments, search, gt],
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const table = catalog.tables.find((t) => t.id === tableId);
  const resolve = useMessages();
  const name = table ? baseTableLabel(catalog, table.name, resolve) : catalog.label;
  const selected = count ? resolveBaseDockSelectionLabel(count, gt) : null;
  const label = [
    name,
    catalog.label,
    environments.find((m) => m.environmentId === catalog.source.environmentId)?.label,
    selected,
  ]
    .filter(Boolean)
    .join(" · ");
  const chip = selected ? name + " · " + selected : undefined;
  const attach = async (host: EnvironmentId, threadId: ThreadId) => {
    setBusy(true);
    setFailed(false);
    try {
      const ref = await referenceSelection(
        await mobileBaseClient(host),
        threadId,
        catalog.source,
        tableId,
        selectionId,
        label,
        endpoint,
        chip,
      );
      appendComposerDraftText(scopedThreadKey(host, threadId), ref + " ");
      close();
      navigation.dispatch(
        selectWorkspaceDetail({ name: "Thread", params: { environmentId: host, threadId } }),
      );
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  return (
    <View className="flex-1 gap-2 px-4 pt-2">
      <AppText className="text-sm text-foreground-muted">{label}</AppText>
      <TextInput
        value={search}
        onChangeText={setSearch}
        accessibilityLabel={gt`Search threads`}
        placeholder={gt`Search threads`}
        autoCorrect={false}
        className="min-h-11 rounded-xl bg-subtle px-3 text-foreground"
      />
      {failed ? <AppText>{gt`Could not verify access. Try again when connected.`}</AppText> : null}
      <LegendList
        style={{ flex: 1 }}
        recycleItems
        data={threads}
        extraData={{ busy, environments, attach }}
        renderScrollComponent={NativeScrollView}
        contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(t) => scopedThreadKey(t.environmentId, t.id)}
        renderItem={({ item: t }) => (
          <BaseAction
            disabled={busy}
            label={[t.title, t.project, t.host].filter(Boolean).join(" · ")}
            onPress={() => void attach(t.environmentId, t.id)}
          />
        )}
        ListEmptyComponent={
          <AppText>
            {search.trim()
              ? gt`No matching threads`
              : gt`Start a conversation to add a Base selection.`}
          </AppText>
        }
      />
    </View>
  );
}
export function NativeBasePage({
  environmentId,
  dataId,
  initialPermissions,
  projectId,
  tableId,
  title,
  result,
  initialChoice,
  manage,
}: Props) {
  const gt = useGT();
  const resolve = useMessages();
  const top = useBarOverlap();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [count, setCount] = useState(0);
  const [selection, setSelection] = useState("");
  const [permissions, showPermissions] = useState(!!initialPermissions);
  const [loaded, setLoaded] = useState<Loaded>();
  const [choice, choose] = useState(tableId ?? initialChoice);
  const [code, setCode] = useState("");
  const [attempt, retry] = useState(0);
  const submitted = useRef<{ attempt: number; code: string } | null>(null);
  const [error, setError] = useState("");
  const canManage = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const canClean = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Open the requested source over its authenticated connection.
  useEffect(() => {
    let current = true;
    const open = async () => {
      const verification =
        submitted.current?.attempt === attempt ? submitted.current.code : undefined;
      submitted.current = null;
      const endpoint = await mobileBaseClient(environmentId, verification);
      const catalog = await endpoint.call<BaseCatalog>({
        op: "describe",
        target: projectId ? { kind: "project", projectId } : { kind: "appData", dataId: dataId! },
      });
      const selected = choice ?? (catalog.tables.length === 1 ? catalog.tables[0]?.id : undefined);
      if (
        (selected && !catalog.tables.some((t) => t.id === selected)) ||
        (result &&
          (result.source.sourceId !== catalog.source.sourceId || result.tableId !== selected))
      )
        throw new BaseProblem({ code: "stale" });
      if (current) {
        setLoaded({ endpoint, catalog, tableId: selected });
        setError("");
      }
    };
    void open().catch((e) => {
      if (current) {
        setLoaded(undefined);
        setSelection("");
        setError(isBaseProblem(e) ? e.code : "offline");
      }
    });
    return () => {
      current = false;
    };
  }, [attempt, environmentId, dataId, projectId, choice, result]);
  const choosingTable = !tableId && !!choice && !!loaded && loaded.catalog.tables.length > 1;
  const hasParent = !!selection || (!initialPermissions && (permissions || choosingTable));
  const back = () => {
    if (selection) setSelection("");
    else if (initialPermissions) navigation.goBack();
    else if (permissions) showPermissions(false);
    else if (choosingTable) choose(undefined);
    else navigation.goBack();
  };
  useHardwareBack(hasParent, () => {
    back();
    return true;
  });
  return (
    <View className="flex-1 bg-screen" style={{ paddingTop: top, paddingBottom: insets.bottom }}>
      <SettingsAppBar
        title={
          selection
            ? gt`Choose a conversation`
            : permissions
              ? gt`Access permissions`
              : (title ?? loaded?.catalog.label ?? gt`Base`)
        }
        guardBack={hasParent}
        onBack={back}
      />
      {error ? (
        <View className="gap-3 p-4">
          <AppText>
            {error === "verify" || error === "changed"
              ? gt`Enter the device code shown in Base on the other computer.`
              : error === "unsupported"
                ? gt`Update Bottega on the connected computer to use Base.`
                : error === "update_x"
                  ? gt`Update X on the source computer to filter by viewing date.`
                  : error === "stale"
                    ? gt`This table is no longer available.`
                    : gt`Could not verify access. Try again when connected.`}
          </AppText>
          {error === "verify" || error === "changed" ? (
            <TextInput
              value={code}
              onChangeText={setCode}
              autoCorrect={false}
              autoCapitalize="none"
              className="min-h-11 rounded-xl bg-subtle px-3 text-foreground"
            />
          ) : null}
          <BaseAction
            label={gt`Try again`}
            onPress={() => {
              submitted.current = code ? { attempt: attempt + 1, code } : null;
              setCode("");
              retry(attempt + 1);
            }}
          />
        </View>
      ) : null}
      {!loaded && !error ? <AppText className="p-4">{gt`Opening Base…`}</AppText> : null}
      {loaded && permissions ? (
        <Access loaded={loaded} onStale={() => retry((v) => v + 1)} />
      ) : null}
      {selection && loaded?.tableId ? (
        <BaseConversations
          endpoint={loaded.endpoint}
          catalog={loaded.catalog}
          tableId={loaded.tableId}
          selectionId={selection}
          count={count}
          close={() => setSelection("")}
        />
      ) : null}
      {loaded?.tableId ? (
        <View className="flex-1" style={selection || permissions ? { display: "none" } : undefined}>
          <Table
            key={baseDocumentKey(loaded.endpoint, loaded.catalog, loaded.tableId)}
            loaded={loaded}
            result={result}
            ask={(id, n) => {
              setSelection(id);
              setCount(n);
            }}
          />
        </View>
      ) : loaded && !permissions ? (
        <ScrollView contentContainerClassName="gap-2 p-4">
          {loaded.catalog.tables.map((t) => (
            <BaseAction
              key={t.id}
              label={baseTableLabel(loaded.catalog, t.name, resolve)}
              onPress={() => choose(t.id)}
            />
          ))}
          {!loaded.catalog.tables.length ? <AppText>{gt`No visible tables`}</AppText> : null}
        </ScrollView>
      ) : null}
      {!selection && !permissions ? (
        <View className="flex-row justify-end gap-2 px-3 py-1">
          {loaded && canManage ? (
            <BaseAction label={gt`Access`} onPress={() => showPermissions(true)} />
          ) : null}
          {dataId && canClean ? (
            <BaseAction label={gt`Manage data`} onPress={() => manage(choice ?? loaded?.tableId)} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
