/**
 * [INPUT]: Connected environment usage limits, pooled accounts, HTTP quota sources, selection filters, and navigation callbacks.
 * [OUTPUT]: LiquidUsageLimitsSection (Settings Usage -> Limits tab) and LiquidAccountLimits (composer sheet & popover usage cards) rendering animated flowing-water vertical column gauges.
 * [POS]: Bottega's mobile usage-limits presentation layer in apps/mobile/src/features/apps/usage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  remainingPercent,
  usageLimitDisplayPercent,
  type LimitAccount,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  limitsNotice,
} from "@t3tools/shared/usageLimitsCopy";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react-native";
import { type ReactNode, use, useState } from "react";
import { Pressable, View } from "react-native";

import { ProviderIcon } from "../../../components/ProviderIcon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import type { MessageResolver } from "../../../i18n/messages";
import { cn } from "../../../lib/cn";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { usageLimitsShowUsedAtom } from "../../../state/preferences";
import { environmentPresentations } from "../../../state/presentation";
import { useAtomValueWhileVisible } from "../../home/home-route-visibility";
import { resetLabels } from "../../usage/UsageLimitsSection";
import { LiquidUsageColumn } from "./LiquidUsageColumn";
import {
  derivePoolWindowSubtitle,
  deriveWindowSubtitle,
  partitionLiquidColumns,
  splitUsageWindowHeader,
} from "./usageLiquidBars.logic";

const MAX_COLUMNS_COMPACT = 4;
const MAX_COLUMNS_WIDE = 6;
const SINGLE_COLUMN_MAX_WIDTH = 164;
const WIDE_PAIR_MAX_WIDTH = 196;
const SPACER_SLOTS = ["slot-1", "slot-2", "slot-3", "slot-4", "slot-5"] as const;

function formatCompactPlan(plan: string | undefined): string | null {
  if (!plan) return null;
  const compact = plan
    .trim()
    .replace(/^ChatGPT\s+/i, "")
    .replace(/\s+Subscription$/i, "")
    .trim();
  return compact.length > 0 ? compact : null;
}

function emailInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase();
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

function accountDisplayName(account: LimitAccount, resolve: MessageResolver): string {
  if (account.displayName) return account.displayName;
  if (!account.email) return providerClients.get(account.driver)?.label ?? account.driver;
  return (
    emailInitials(account.email) || resolve(msg({ context: "fallback account name" })`Account`)
  );
}

function ProviderBadge({
  driver,
  size = 17,
}: {
  readonly driver: ServerProvider["driver"];
  readonly size?: number;
}) {
  return (
    <View className="size-7 items-center justify-center rounded-lg border border-border bg-card">
      <ProviderIcon provider={driver} size={size} />
    </View>
  );
}

function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  return (
    <View
      className="size-5 items-center justify-center rounded-full"
      style={{ backgroundColor: `hsl(${hue}, 45%, 82%)` }}
    >
      <Text className="text-[9px] font-t3-bold" style={{ color: `hsl(${hue}, 45%, 28%)` }}>
        {emailInitials(email)}
      </Text>
    </View>
  );
}

function LiquidProviderPoolCard({
  pool,
  now,
  environmentIds,
  wide,
  active,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly environmentIds: readonly string[] | null;
  readonly wide: boolean;
  readonly active: boolean;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const m = useMessages();
  const showUsed = useAtomValue(usageLimitsShowUsedAtom) === true;
  const windows = displayLimitWindows(pool);
  const [expandedWindowKey, setExpandedWindowKey] = useState<string | null>(null);

  if (windows.length === 0) return null;

  const isMultiAccount = pool.accounts.length > 1;
  const singleAccount = pool.accounts.length === 1 ? pool.accounts[0] : undefined;
  const compactPlan = formatCompactPlan(singleAccount?.plan);
  const singleCredits = singleAccount?.limits.resetCredits?.availableCount ?? 0;
  const maxPerRow = wide ? MAX_COLUMNS_WIDE : MAX_COLUMNS_COMPACT;
  const rows = partitionLiquidColumns(windows, maxPerRow);
  const columnsPerRow = rows[0]?.length ?? 1;
  const expandedWindow = isMultiAccount
    ? (windows.find((window) => `${window.kind}:${window.id}` === expandedWindowKey) ?? null)
    : null;

  const openAccount = (account: LimitAccount, window: LimitPoolWindow) =>
    navigation.navigate("SettingsUsageAccount", {
      accountKey: account.key,
      windowId: window.id,
      windowKind: window.kind,
      environmentIds,
    });

  return (
    <View className="gap-3.5 rounded-[24px] border-continuous bg-grouped-card p-4">
      <View className="flex-row items-center gap-2.5">
        <ProviderBadge driver={pool.driver} />
        <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
          <Text numberOfLines={1} className="shrink text-base font-t3-semibold text-foreground">
            {providerClients.get(pool.driver)?.label ?? pool.driver}
          </Text>
          {compactPlan ? (
            <Text numberOfLines={1} className="shrink text-xs text-foreground-muted">
              · {compactPlan}
            </Text>
          ) : null}
        </View>
        {isMultiAccount ? (
          <Text className="shrink-0 text-xs text-foreground-muted">
            {gt`${plural(
              { count: pool.accounts.length },
              {
                one: part`${{ count: pool.accounts.length }} account`,
                other: part`${{ count: pool.accounts.length }} accounts`,
              },
            )}`}
          </Text>
        ) : singleCredits > 0 ? (
          <View className="shrink-0 flex-row items-center gap-1 rounded-full bg-subtle-strong px-2 py-0.5">
            <SymbolView name="ticket" size={12} tintColorClassName="accent-icon" />
            <Text className="text-xs font-t3-medium tabular-nums text-foreground">
              {singleCredits}
            </Text>
          </View>
        ) : null}
      </View>

      <View className="gap-4">
        {rows.map((row, rowIndex) => {
          const singleColumn = rows.length === 1 && row.length === 1;
          const widePair = wide && rows.length === 1 && row.length <= 2;
          const rowKey = row.map((window) => `${window.kind}:${window.id}`).join("|");
          const spacers = SPACER_SLOTS.slice(0, Math.max(0, columnsPerRow - row.length));
          return (
            <View key={rowKey} className="flex-row items-start gap-2.5">
              {row.map((window, colIndex) => {
                const index = rowIndex * columnsPerRow + colIndex;
                const windowKey = `${window.kind}:${window.id}`;
                const details =
                  pool.driver === "cursor"
                    ? cursorUsageWindowDetails(window.id, pool, m)
                    : undefined;
                const header = splitUsageWindowHeader({
                  label: details ? details.label : window.label,
                  kind: window.kind,
                  windowDurationMins: window.members[0]?.window.windowDurationMins,
                });
                const subtitle = derivePoolWindowSubtitle(window, now);
                const selected = isMultiAccount && expandedWindowKey === windowKey;
                const handlePress = () => {
                  if (singleAccount) {
                    openAccount(singleAccount, window);
                    return;
                  }
                  setExpandedWindowKey((current) => (current === windowKey ? null : windowKey));
                };
                return (
                  <View
                    key={windowKey}
                    className={singleColumn ? "w-1/2" : "min-w-0 flex-1"}
                    style={
                      singleColumn
                        ? { maxWidth: SINGLE_COLUMN_MAX_WIDTH }
                        : widePair
                          ? { maxWidth: WIDE_PAIR_MAX_WIDTH }
                          : undefined
                    }
                  >
                    <LiquidUsageColumn
                      header={header}
                      fallbackLabel={window.label}
                      remainingPercent={window.remainingPercent}
                      subtitle={subtitle}
                      columnIndex={index}
                      height={wide ? 124 : 116}
                      selected={selected}
                      active={active}
                      onPress={handlePress}
                      accessibilityHint={
                        isMultiAccount ? gt`Show accounts in this window` : gt`Show account details`
                      }
                      testID={`liquid-usage-column-${pool.driver}-${window.id}`}
                    />
                  </View>
                );
              })}
              {spacers.map((slot) => (
                <View key={`${rowKey}:${slot}`} className="min-w-0 flex-1" />
              ))}
            </View>
          );
        })}
      </View>

      {expandedWindow ? (
        <View className="border-t border-border-subtle pt-2">
          {expandedWindow.columns.map(({ account, window }) => {
            if (!window) return null;
            const credits = account.limits.resetCredits?.availableCount ?? 0;
            const reset = resetLabels(window, now, m);
            return (
              <Pressable
                key={account.key}
                accessibilityRole="button"
                accessibilityHint={gt`Show account details`}
                onPress={() => openAccount(account, expandedWindow)}
                className="min-h-[44px] flex-row items-center gap-2.5 active:opacity-60"
              >
                {account.email ? (
                  <AccountChip email={account.email} />
                ) : (
                  <View className="size-5 items-center justify-center rounded-full bg-subtle-strong">
                    <ProviderIcon provider={account.driver} size={11} />
                  </View>
                )}
                <Text
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-sm font-t3-medium text-foreground"
                >
                  {accountDisplayName(account, m)}
                </Text>
                <Text className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {usageLimitDisplayPercent(remainingPercent(window), showUsed)}%
                </Text>
                {reset ? (
                  <View className="flex-row items-center gap-1">
                    <SymbolView
                      name="arrow.clockwise"
                      size={11}
                      tintColorClassName="accent-foreground-muted"
                    />
                    <Text className="font-mono text-xs tabular-nums text-foreground-muted">
                      {reset.compact}
                    </Text>
                  </View>
                ) : null}
                {credits > 0 ? (
                  <View className="flex-row items-center gap-0.5">
                    <SymbolView name="ticket" size={12} tintColorClassName="accent-icon" />
                    <Text className="text-xs font-t3-medium tabular-nums text-foreground">
                      {credits}
                    </Text>
                  </View>
                ) : null}
                <SymbolView name="chevron.right" size={11} tintColorClassName="accent-chevron" />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function LiquidWindowGrid({
  windows,
  now,
  compact = false,
  wide = false,
  active,
  keyPrefix,
}: {
  readonly windows: readonly ServerProviderUsageWindow[];
  readonly now: number;
  readonly compact?: boolean;
  readonly wide?: boolean;
  readonly active: boolean;
  readonly keyPrefix: string;
}) {
  const maxPerRow = wide ? MAX_COLUMNS_WIDE : MAX_COLUMNS_COMPACT;
  const rows = partitionLiquidColumns(windows, maxPerRow);
  const columnsPerRow = rows[0]?.length ?? 1;

  return (
    <View className={compact ? "gap-3" : "gap-4"}>
      {rows.map((row, rowIndex) => {
        const singleColumn = rows.length === 1 && row.length === 1;
        const rowKey = row.map((window) => `${keyPrefix}:${window.id}`).join("|");
        const spacers = SPACER_SLOTS.slice(0, Math.max(0, columnsPerRow - row.length));
        return (
          <View key={rowKey} className={cn("flex-row items-start", compact ? "gap-2" : "gap-2.5")}>
            {row.map((window, colIndex) => {
              const index = rowIndex * columnsPerRow + colIndex;
              const header = splitUsageWindowHeader({
                label: window.label,
                kind: window.kind,
                windowDurationMins: window.windowDurationMins,
              });
              const remaining = remainingPercent(window);
              const subtitle = deriveWindowSubtitle(window, now);
              return (
                <View
                  key={`${keyPrefix}:${window.id}`}
                  className={singleColumn ? "w-1/2" : "min-w-0 flex-1"}
                  style={singleColumn ? { maxWidth: SINGLE_COLUMN_MAX_WIDTH } : undefined}
                >
                  <LiquidUsageColumn
                    header={header}
                    fallbackLabel={window.label}
                    remainingPercent={remaining}
                    subtitle={subtitle}
                    columnIndex={index}
                    compact={compact}
                    active={active}
                  />
                </View>
              );
            })}
            {spacers.map((slot) => (
              <View key={`${rowKey}:${slot}`} className="min-w-0 flex-1" />
            ))}
          </View>
        );
      })}
    </View>
  );
}

/** Settings -> Usage -> Limits view rendered with animated flowing-water vertical column gauges. */
export function LiquidUsageLimitsSection({
  now,
  failedLabels,
  selectedEnvironmentIds,
  wide = false,
}: {
  readonly now: number;
  readonly failedLabels: readonly string[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly wide?: boolean;
}) {
  const isFocused = useIsFocused();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const active = isFocused && tabActive;
  const presentations = useAtomValueWhileVisible(
    environmentPresentations.presentationsWithProvidersAtom,
    tabActive,
  );
  const selected =
    selectedEnvironmentIds === null
      ? presentations
      : new Map([...presentations].filter(([id]) => selectedEnvironmentIds.has(id)));
  const pools = collectLimitPools(collectLimitAccounts(selected), now);
  const quotaSources = collectHttpQuotaSources(selected);
  const m = useMessages();
  const notices = collectLimitNotices(selected, m);
  const externalLinks = collectExternalUsageLinks(selected, m);
  const gt = useGT();
  const environmentIds = selectedEnvironmentIds === null ? null : [...selectedEnvironmentIds];

  return (
    <View className="gap-5">
      {pools.length === 0 &&
      notices.length === 0 &&
      failedLabels.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <Text className="py-12 text-center text-base text-foreground-muted">
          {selected.size === 0
            ? gt`Select an environment to see limits.`
            : gt`No provider on the selected environments reports subscription limits.`}
        </Text>
      ) : null}

      {quotaSources.map((source) => (
        <View
          key={source.key}
          className="gap-4 rounded-[24px] border-continuous bg-grouped-card p-4"
        >
          <Text className="text-base font-t3-semibold text-foreground">{source.label}</Text>
          {source.quotaAccounts?.map((account) => (
            <View key={account.id} className="gap-2.5">
              <Text className="text-xs font-t3-medium text-foreground-muted">{account.label}</Text>
              <LiquidWindowGrid
                windows={account.windows}
                now={now}
                wide={wide}
                active={active}
                keyPrefix={`${source.key}:${account.id}`}
              />
            </View>
          ))}
        </View>
      ))}

      {pools.map((pool) => (
        <LiquidProviderPoolCard
          key={pool.driver}
          pool={pool}
          now={now}
          environmentIds={environmentIds}
          wide={wide}
          active={active}
        />
      ))}

      {externalLinks.map((link) => (
        <View key={link.url} className="gap-3 rounded-xl border border-border-subtle p-4">
          <Text className="text-base font-t3-medium text-foreground">{link.label}</Text>
          <Text className="text-xs text-foreground-muted">{link.accounts.join(", ")}</Text>
          {link.message ? (
            <Text className="text-sm text-foreground-muted">{link.message}</Text>
          ) : null}
          <Pressable
            accessibilityRole="link"
            className="min-h-11 justify-center"
            onPress={() => void tryOpenExternalUrl(link.url)}
          >
            <Text className="text-sm font-t3-medium text-primary">
              <T>Manage usage</T>
            </Text>
          </Pressable>
        </View>
      ))}

      {notices.length > 0 || failedLabels.length > 0 ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="flex-row items-start gap-2 rounded-xl border border-warning-border bg-warning px-3.5 py-3"
        >
          <SymbolView
            name="exclamationmark.triangle"
            size={16}
            tintColorClassName="accent-warning-foreground"
          />
          <View className="min-w-0 flex-1 gap-0.5">
            {notices.map((notice) => (
              <Text key={notice} className="text-sm font-t3-medium text-warning-foreground">
                {notice}
              </Text>
            ))}
            {failedLabels.length > 0 ? (
              <Text className="text-sm font-t3-medium text-warning-foreground">
                <T>
                  <Var>{failedLabels.join(", ")}</Var> could not refresh limits. Showing the last
                  known values.
                </T>
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function AccountInstanceLabel({ value }: { readonly value: string }) {
  const [revealed, setRevealed] = useState(false);
  const gt = useGT();
  if (!value.includes("@")) {
    return (
      <Text className="shrink text-xs text-foreground-tertiary" numberOfLines={1}>
        · {value}
      </Text>
    );
  }
  return (
    <Pressable
      className="shrink active:opacity-60"
      accessibilityRole="button"
      accessibilityLabel={revealed ? gt`Hide account label` : gt`Reveal account label`}
      onPress={() => setRevealed((current) => !current)}
    >
      <Text className="text-xs text-foreground-tertiary" numberOfLines={1}>
        · {revealed ? value : "••••••@••••••"}
      </Text>
    </Pressable>
  );
}

/** Drop-in account limits block for composer sheets and popovers using compact flowing-water columns. */
export function LiquidAccountLimits(props: {
  readonly driver: ServerProvider["driver"];
  readonly accentColor?: string | undefined;
  readonly label: string;
  readonly instanceLabel: string;
  readonly detail: string | undefined;
  readonly limits: ServerProvider["usageLimits"];
  readonly now: number;
  readonly first: boolean;
  readonly dense?: boolean;
  readonly trailing?: ReactNode;
  readonly footer?: ReactNode;
}) {
  const { limits, now, dense = false } = props;
  const m = useMessages();
  if (!limits) return null;
  const notice = limitsNotice(limits, m);
  const externalUsage = limits.externalUsage;
  const padding = dense ? "px-4 py-3.5" : "p-4";
  const compactPlan = formatCompactPlan(props.detail);

  return (
    <View
      className={
        props.first ? `gap-3 ${padding}` : `gap-3 border-t border-border-subtle ${padding}`
      }
    >
      <View className="flex-row items-center gap-2">
        <ProviderBadge driver={props.driver} size={15} />
        <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
          <Text numberOfLines={1} className="shrink text-base font-t3-semibold text-foreground">
            {props.label}
          </Text>
          {props.instanceLabel !== props.label ? (
            <AccountInstanceLabel key={props.instanceLabel} value={props.instanceLabel} />
          ) : null}
          {compactPlan ? (
            <Text className="shrink text-xs text-foreground-muted" numberOfLines={1}>
              · {compactPlan}
            </Text>
          ) : null}
        </View>
        {props.trailing}
      </View>

      {notice ? (
        <Text className="text-sm text-foreground-muted">{notice}</Text>
      ) : (
        <LiquidWindowGrid
          windows={limits.windows}
          now={now}
          compact={dense}
          active
          keyPrefix={props.instanceLabel}
        />
      )}

      {externalUsage ? (
        <Pressable
          accessibilityRole="link"
          className="min-h-11 justify-center"
          onPress={() => void tryOpenExternalUrl(externalUsage.url)}
        >
          <Text className="text-sm font-t3-medium text-primary">
            <T>Manage usage</T>
          </Text>
        </Pressable>
      ) : null}
      {props.footer}
    </View>
  );
}
