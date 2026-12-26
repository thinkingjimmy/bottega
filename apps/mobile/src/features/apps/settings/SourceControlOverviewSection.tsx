/**
 * [INPUT]: Selected Settings environments, source control discovery atoms, and issue tracker connections.
 * [OUTPUT]: L1 Source control overview card, L2 C1 per-machine providers screen with inline collapsible unavailable rows, and compact Issue tracker rows.
 * [POS]: Implements the mobile C1 Source control & issues settings redesign.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { IssueTrackerConnection, IssueTrackerConnectionList } from "@t3tools/contracts/issue";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import type {
  SourceControlDiscoveryResult,
  SourceControlProviderDiscoveryItem,
} from "@t3tools/contracts/sourceControl";
// bottega: Hide unapproved source control providers from mobile Source Control settings.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useCallback, useContext, useState, type ReactNode } from "react";
import { AppState, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResolveClassNames } from "uniwind";

import { EnvironmentMachineSymbol } from "../../../components/EnvironmentMachineSymbol";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { RowPressable } from "../../../components/ui/RowPressable";
import { ScreenScrollView as ScrollView } from "../../../components/ui/ScreenScrollView";
import { cn } from "../../../lib/cn";
import { formatEnvironmentQueryError } from "../../../state/query";
import { sourceControlEnvironment } from "../../../state/sourceControl";
import {
  ConnectionStatusDot,
  type ConnectionStatusDotState,
} from "../../connection/ConnectionStatusDot";
import { SourceControlIcon } from "../../projects/SourceControlIcon";
import { SettingsScreen } from "../../settings/components/SettingsScreen";
import { SettingsSection } from "../../settings/components/SettingsSection";
import {
  useSettingsEnvironmentFilter,
  type SettingsTarget,
} from "../../settings/settings-environment-filter";
import { ListRowSeparator } from "./ListRowSeparator";
import {
  classifyIssueTrackerStatus,
  extractProviderCliGuidance,
  partitionMachineProviders,
  summarizeOverviewProviders,
  type ClassifiedSourceControlProvider,
  type ProviderStatusTone,
} from "./sourceControlSettings.logic";

const ICON_SIZE = Platform.OS === "android" ? 20 : 18;

const multiDiscoveryAtom = Atom.family((environmentIdsKey: string) =>
  Atom.make((get) => {
    if (environmentIdsKey.length === 0) return [];
    const environmentIds = environmentIdsKey.split("\0") as Array<EnvironmentId>;
    return environmentIds.map((environmentId) => ({
      environmentId,
      result: get(sourceControlEnvironment.discovery({ environmentId, input: {} })),
    }));
  }),
);

function dotStateForTone(tone: ProviderStatusTone): ConnectionStatusDotState | null {
  switch (tone) {
    case "ready":
      return "connected";
    case "warn":
      return "connecting";
    case "error":
      return "error";
    case "muted":
      return "available";
    case "neutral":
      return null;
  }
}

function statusTextClassForTone(tone: ProviderStatusTone): string {
  switch (tone) {
    case "warn":
      return "text-warning-foreground";
    case "error":
      return "text-danger-foreground";
    case "ready":
    case "neutral":
    case "muted":
      return "text-foreground-muted";
  }
}

function CompactSettingsNavRow(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly subtitle?: string | null;
  readonly statusLabel?: string | null;
  readonly statusTone?: ProviderStatusTone;
  readonly showStatusDot?: boolean;
  readonly separated: boolean;
  readonly muted?: boolean;
  readonly onPress: () => void;
}) {
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const tone = props.statusTone ?? "neutral";
  const dotState = props.showStatusDot ? dotStateForTone(tone) : null;

  return (
    <View className="bg-grouped-card">
      {props.separated ? <ListRowSeparator inset="icon" /> : null}
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={[props.label, props.subtitle, props.statusLabel]
          .filter(Boolean)
          .join(", ")}
        onPress={props.onPress}
        android_ripple={{ color: rippleStyle.backgroundColor }}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
      >
        <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-3">
          <View className={cn("size-6 items-center justify-center", props.muted && "opacity-75")}>
            {props.icon}
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text
              numberOfLines={1}
              className={cn(
                "text-base font-t3-medium leading-snug",
                props.muted ? "text-foreground/80" : "text-foreground",
              )}
            >
              {props.label}
            </Text>
            {props.subtitle ? (
              <Text numberOfLines={1} className="text-xs text-foreground-muted">
                {props.subtitle}
              </Text>
            ) : null}
          </View>
          <View className="max-w-[48%] shrink-0 flex-row items-center justify-end gap-1.5">
            {dotState ? <ConnectionStatusDot state={dotState} pulse={false} size={7} /> : null}
            {props.statusLabel ? (
              <Text
                numberOfLines={1}
                className={cn("shrink text-sm font-t3-medium", statusTextClassForTone(tone))}
              >
                {props.statusLabel}
              </Text>
            ) : null}
            <SymbolView
              name="chevron.right"
              size={14}
              tintColorClassName="accent-chevron"
              type="monochrome"
              weight="semibold"
            />
          </View>
        </View>
      </RowPressable>
    </View>
  );
}

/**
 * L1 overview card for Source control & issues: surfaces connected and attention-needed
 * providers across selected environments plus a clean entry to the full C1 directory.
 */
export function SourceControlOverviewSection(props: {
  readonly environments: readonly SettingsTarget[];
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigation = useNavigation();
  const registry = useContext(RegistryContext);
  const envKey = props.environments.map((env) => env.environmentId).join("\0");
  const discoveryEntries = useAtomValue(multiDiscoveryAtom(envKey));

  if (props.environments.length === 0) return null;

  const envLabelById = new Map(
    props.environments.map((env) => [env.environmentId, env.label] as const),
  );
  const failedEnvs = discoveryEntries.flatMap((entry) =>
    entry.result._tag === "Failure"
      ? [
          {
            environmentId: entry.environmentId,
            label: envLabelById.get(entry.environmentId) ?? "",
            error: formatEnvironmentQueryError(entry.result.cause, messages),
            waiting: entry.result.waiting,
          },
        ]
      : [],
  );
  const anyFailedPending = failedEnvs.some((entry) => entry.waiting);
  const rescanFailed = () => {
    for (const entry of failedEnvs) {
      const atom = sourceControlEnvironment.discovery({
        environmentId: entry.environmentId,
        input: {},
      });
      if (!registry.get(atom).waiting) registry.refresh(atom);
    }
  };
  const snapshots = discoveryEntries.map((entry) => {
    const data = AsyncResult.getOrElse(
      entry.result,
      (): SourceControlDiscoveryResult | null => null,
    );
    return {
      environmentId: entry.environmentId,
      environmentLabel: envLabelById.get(entry.environmentId) ?? "",
      // bottega: Hide Bitbucket Data Center until product approval.
      items: (data?.sourceControlProviders ?? []).filter(
        (item) => !(item.kind === "bitbucket-data-center" && isHidden("bitbucket-data-center")),
      ),
    };
  });

  const overviewItems = summarizeOverviewProviders(snapshots);
  const platformCount = snapshots.reduce((max, snap) => Math.max(max, snap.items.length), 0);
  const multiEnv = props.environments.length > 1;
  const manageCountLabel = multiEnv
    ? gt`${plural(
        { count: props.environments.length },
        {
          one: part`${{ count: props.environments.length }} computer`,
          other: part`${{ count: props.environments.length }} computers`,
        },
      )}`
    : platformCount > 0
      ? gt`${plural(
          { count: platformCount },
          {
            one: part`${{ count: platformCount }} platform`,
            other: part`${{ count: platformCount }} platforms`,
          },
        )}`
      : null;

  return (
    <SettingsSection title={gt`Source control providers`}>
      {failedEnvs.length > 0 ? (
        <View className="gap-2.5 bg-grouped-card px-4 py-3">
          <View className="gap-1 rounded-xl border border-danger-border bg-danger px-3 py-2.5">
            {failedEnvs.map((entry) => (
              <Text
                key={entry.environmentId}
                selectable
                className="text-xs leading-relaxed text-danger-foreground"
              >
                {multiEnv && entry.label ? `${entry.label}: ${entry.error}` : entry.error}
              </Text>
            ))}
          </View>
          <View className="flex-row justify-end">
            <Button
              label={gt`Scan again`}
              tone="secondary"
              size="compact"
              loading={anyFailedPending}
              onPress={rescanFailed}
            />
          </View>
        </View>
      ) : null}

      {overviewItems.map((summary, index) => {
        const definition = sourceControlClients.find(summary.kind);
        let subtitle: string | null = null;
        let statusLabel: string;

        if (summary.statusKind === "authenticated") {
          statusLabel = gt({ context: "source control provider ready badge" })`Ready`;
          const accountLabel = summary.accounts.join(", ");
          if (multiEnv) {
            const envCountText = gt`${plural(
              { count: summary.readyCount },
              {
                one: part`${{ count: summary.readyCount }} computer connected`,
                other: part`${{ count: summary.readyCount }} computers connected`,
              },
            )}`;
            subtitle = accountLabel ? `${accountLabel} · ${envCountText}` : envCountText;
          } else {
            subtitle = accountLabel || null;
          }
        } else if (summary.statusKind === "mixed") {
          statusLabel = gt`Attention`;
          subtitle = gt`${{ ready: summary.readyCount }} ready · ${{ attention: summary.attentionCount }} need attention`;
        } else if (summary.statusKind === "verification-failed") {
          statusLabel = gt`Verify failed`;
          subtitle =
            summary.attentionEnvironmentLabels.length === 1
              ? summary.attentionEnvironmentLabels[0]!
              : gt`${plural(
                  { count: summary.attentionCount },
                  {
                    one: part`${{ count: summary.attentionCount }} computer`,
                    other: part`${{ count: summary.attentionCount }} computers`,
                  },
                )}`;
        } else if (summary.statusKind === "credentials-rejected") {
          statusLabel = gt`Credential rejected`;
          subtitle =
            summary.attentionEnvironmentLabels.length === 1
              ? summary.attentionEnvironmentLabels[0]!
              : gt`${plural(
                  { count: summary.attentionCount },
                  {
                    one: part`${{ count: summary.attentionCount }} computer`,
                    other: part`${{ count: summary.attentionCount }} computers`,
                  },
                )}`;
        } else if (summary.statusKind === "hosts-disabled") {
          statusLabel = gt`Hosts off`;
          subtitle =
            summary.attentionEnvironmentLabels.length === 1
              ? summary.attentionEnvironmentLabels[0]!
              : null;
        } else {
          statusLabel = gt`Not signed in`;
          subtitle =
            summary.attentionEnvironmentLabels.length === 1
              ? gt`${{ environment: summary.attentionEnvironmentLabels[0]! }} · Sign in required`
              : gt`${plural(
                  { count: summary.attentionCount },
                  {
                    one: part`${{ count: summary.attentionCount }} computer needs sign-in`,
                    other: part`${{ count: summary.attentionCount }} computers need sign-in`,
                  },
                )}`;
        }

        return (
          <CompactSettingsNavRow
            key={summary.kind}
            icon={
              <SourceControlIcon
                icon={definition?.icon ?? null}
                size={ICON_SIZE}
                colorClassName="accent-icon"
              />
            }
            label={summary.label}
            subtitle={subtitle}
            statusLabel={statusLabel}
            statusTone={summary.tone}
            showStatusDot
            separated={index > 0 || failedEnvs.length > 0}
            onPress={() => {
              if (summary.directTarget) {
                navigation.navigate("SettingsSourceControlProvider", summary.directTarget);
              } else {
                navigation.navigate("SettingsSourceControlProviders");
              }
            }}
          />
        );
      })}

      <CompactSettingsNavRow
        icon={
          <View className="size-6 items-center justify-center rounded-full bg-subtle">
            <SymbolView name="line.3.horizontal" size={13} tintColorClassName="accent-icon" />
          </View>
        }
        label={gt`Manage all providers`}
        statusLabel={manageCountLabel}
        statusTone="neutral"
        separated={overviewItems.length > 0 || failedEnvs.length > 0}
        onPress={() => navigation.navigate("SettingsSourceControlProviders")}
      />
    </SettingsSection>
  );
}

/**
 * L2 C1 directory: flat per-computer cards showing available providers up front and
 * collapsing unavailable providers inline at the bottom of each computer card.
 */
export function SettingsSourceControlProvidersRouteScreen() {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const registry = useContext(RegistryContext);
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const [expandedEnvs, setExpandedEnvs] = useState<Readonly<Record<string, boolean>>>({});

  const envKey = selectedTargets.map((env) => env.environmentId).join("\0");
  const discoveryEntries = useAtomValue(multiDiscoveryAtom(envKey));
  const anyPending = discoveryEntries.some((entry) => entry.result.waiting);

  const refreshAll = useCallback(() => {
    for (const env of selectedTargets) {
      const atom = sourceControlEnvironment.discovery({
        environmentId: env.environmentId,
        input: {},
      });
      if (!registry.get(atom).waiting) registry.refresh(atom);
    }
  }, [registry, selectedTargets]);

  // Re-check when returning from a terminal login or CLI install on the host computer.
  useFocusEffect(
    useCallback(() => {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") refreshAll();
      });
      return () => subscription.remove();
    }, [refreshAll]),
  );

  const toggleExpanded = (environmentId: EnvironmentId) => {
    setExpandedEnvs((current) => ({
      ...current,
      [environmentId]: !current[environmentId],
    }));
  };

  return (
    <SettingsScreen
      title={gt`Source control providers`}
      actions={
        selectedTargets.length > 0
          ? [
              {
                accessibilityLabel: gt`Rescan servers`,
                icon: "arrow.clockwise",
                loading: anyPending,
                disabled: anyPending,
                onPress: refreshAll,
              },
            ]
          : undefined
      }
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {selectedTargets.length === 0 ? (
          <Text className="px-2 text-base text-foreground-muted">
            {gt`Connect an environment to manage its source control providers.`}
          </Text>
        ) : (
          selectedTargets.map((env, envIndex) => {
            const entry = discoveryEntries[envIndex];
            const result = entry?.result;
            const data = result
              ? AsyncResult.getOrElse(result, (): SourceControlDiscoveryResult | null => null)
              : null;
            const error =
              result && result._tag === "Failure"
                ? formatEnvironmentQueryError(result.cause, messages)
                : null;
            const isPending = Boolean(result?.waiting);
            // bottega: Hide Bitbucket Data Center until product approval.
            const items: ReadonlyArray<SourceControlProviderDiscoveryItem> = (
              data?.sourceControlProviders ?? []
            ).filter(
              (item) =>
                !(item.kind === "bitbucket-data-center" && isHidden("bitbucket-data-center")),
            );

            return (
              <MachineProvidersCard
                key={env.environmentId}
                environment={env}
                items={items}
                error={error}
                isPending={isPending}
                expanded={Boolean(expandedEnvs[env.environmentId])}
                onToggleExpanded={() => toggleExpanded(env.environmentId)}
                onRescan={() =>
                  registry.refresh(
                    sourceControlEnvironment.discovery({
                      environmentId: env.environmentId,
                      input: {},
                    }),
                  )
                }
                onOpenProvider={(kind) =>
                  navigation.navigate("SettingsSourceControlProvider", {
                    environmentId: env.environmentId,
                    kind,
                  })
                }
              />
            );
          })
        )}
      </ScrollView>
    </SettingsScreen>
  );
}

function MachineProvidersCard(props: {
  readonly environment: SettingsTarget;
  readonly items: ReadonlyArray<SourceControlProviderDiscoveryItem>;
  readonly error: string | null;
  readonly isPending: boolean;
  readonly expanded: boolean;
  readonly onToggleExpanded: () => void;
  readonly onRescan: () => void;
  readonly onOpenProvider: (kind: SourceControlProviderDiscoveryItem["kind"]) => void;
}) {
  const gt = useGT();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const partitioned = partitionMachineProviders(props.items);

  const summaryParts: Array<string> = [];
  if (partitioned.authenticatedCount > 0) {
    summaryParts.push(gt`${{ count: partitioned.authenticatedCount }} ready`);
  }
  if (partitioned.attentionCount > 0) {
    summaryParts.push(gt`${{ count: partitioned.attentionCount }} attention`);
  }
  const summaryText = summaryParts.join(" · ");

  const sectionTitleIcon = (
    <EnvironmentMachineSymbol
      kind={resolveEnvironmentMachineKind(props.environment.serverConfig)}
      size={14}
      tintColorClassName="accent-icon-muted"
    />
  );
  const trailingSummary = summaryText ? (
    <Text numberOfLines={1} className="text-xs text-foreground-muted">
      {summaryText}
    </Text>
  ) : null;

  if (props.items.length === 0) {
    if (props.error) {
      return (
        <SettingsSection
          title={props.environment.label}
          titleIcon={sectionTitleIcon}
          footer={props.error}
        >
          <View className="p-4">
            <Button
              label={gt`Scan again`}
              tone="secondary"
              loading={props.isPending}
              onPress={props.onRescan}
            />
          </View>
        </SettingsSection>
      );
    }
    return (
      <SettingsSection title={props.environment.label} titleIcon={sectionTitleIcon}>
        <View className="px-4 py-3.5">
          <Text className="text-sm text-foreground-muted">
            {props.isPending ? gt`Scanning providers…` : gt`No providers reported on this server.`}
          </Text>
        </View>
      </SettingsSection>
    );
  }

  const labelForAvailable = (entry: ClassifiedSourceControlProvider): string => {
    switch (entry.category) {
      case "authenticated":
        return entry.account ?? gt`Authenticated`;
      case "verification-failed":
        return gt`Verify failed`;
      case "credentials-rejected":
        return gt`Credential rejected`;
      case "unauthenticated-cli":
        return gt`Not signed in`;
      case "hosts-disabled":
        return gt`Hosts off`;
      case "needs-token":
        return gt`Token available`;
      case "unavailable":
        return gt`Unavailable`;
    }
  };

  return (
    <SettingsSection
      title={props.environment.label}
      titleIcon={sectionTitleIcon}
      trailing={trailingSummary}
    >
      {props.error ? (
        <View className="gap-2.5 bg-grouped-card px-4 py-3">
          <View className="rounded-xl border border-danger-border bg-danger px-3 py-2.5">
            <Text selectable className="text-xs leading-relaxed text-danger-foreground">
              {props.error}
            </Text>
          </View>
          <View className="flex-row justify-end">
            <Button
              label={gt`Scan again`}
              tone="secondary"
              size="compact"
              loading={props.isPending}
              onPress={props.onRescan}
            />
          </View>
        </View>
      ) : null}

      {partitioned.available.map((entry, index) => {
        const definition = sourceControlClients.find(entry.item.kind);
        return (
          <CompactSettingsNavRow
            key={entry.item.kind}
            icon={
              <SourceControlIcon
                icon={definition?.icon ?? null}
                size={ICON_SIZE}
                colorClassName="accent-icon"
              />
            }
            label={entry.item.label}
            statusLabel={labelForAvailable(entry)}
            statusTone={entry.tone}
            showStatusDot={entry.tone !== "neutral"}
            separated={index > 0 || props.error !== null}
            onPress={() => props.onOpenProvider(entry.item.kind)}
          />
        );
      })}

      {partitioned.unavailable.length > 0 ? (
        <View className="bg-grouped-card">
          {partitioned.available.length > 0 || props.error !== null ? (
            <ListRowSeparator inset="content" />
          ) : null}
          <RowPressable
            accessibilityRole="button"
            accessibilityState={{ expanded: props.expanded }}
            accessibilityLabel={
              props.expanded
                ? gt`Hide unavailable providers`
                : gt`Unavailable providers (${{ count: partitioned.unavailable.length }})`
            }
            onPress={props.onToggleExpanded}
            android_ripple={{ color: rippleStyle.backgroundColor }}
            unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
            className="bg-grouped-card"
          >
            <View className="min-h-[44px] flex-row items-center justify-between gap-3 px-4 py-2.5">
              <Text className="text-sm font-t3-medium text-foreground-muted">
                {props.expanded
                  ? gt`Hide unavailable providers`
                  : gt`Unavailable providers (${{ count: partitioned.unavailable.length }})`}
              </Text>
              <SymbolView
                name={props.expanded ? "chevron.up" : "chevron.down"}
                size={13}
                tintColorClassName="accent-icon-subtle"
                type="monochrome"
                weight="semibold"
              />
            </View>
          </RowPressable>

          {props.expanded
            ? partitioned.unavailable.map((entry) => {
                const definition = sourceControlClients.find(entry.item.kind);
                const guidance = extractProviderCliGuidance(entry.item, definition);
                const supportsToken = Boolean(definition?.credentials || definition?.settings);
                return (
                  <CompactSettingsNavRow
                    key={entry.item.kind}
                    icon={
                      <SourceControlIcon
                        icon={definition?.icon ?? null}
                        size={ICON_SIZE}
                        colorClassName="accent-icon"
                      />
                    }
                    label={entry.item.label}
                    statusLabel={
                      guidance.isProbeDiagnostic
                        ? gt`Unavailable`
                        : supportsToken
                          ? gt`Token available`
                          : gt`CLI missing`
                    }
                    statusTone="muted"
                    separated
                    muted
                    onPress={() => props.onOpenProvider(entry.item.kind)}
                  />
                );
              })
            : null}
        </View>
      ) : null}
    </SettingsSection>
  );
}

/** Compact single-line status section for Issue trackers (Linear / Jira) matching the L1 layout. */
export function CompactIssueTrackerSection(props: {
  readonly title: string;
  readonly trackers: ReadonlyArray<IssueTrackerConnection>;
  readonly bindings: IssueTrackerConnectionList["bindings"];
  readonly renderIcon: (tracker: IssueTrackerConnection) => ReactNode;
  readonly onOpenTracker: (tracker: IssueTrackerConnection) => void;
}) {
  return (
    <SettingsSection title={props.title}>
      {props.trackers.map((tracker, index) => (
        <CompactIssueTrackerRow
          key={`${tracker.tracker}-${tracker.accountId ?? ""}`}
          icon={props.renderIcon(tracker)}
          tracker={tracker}
          bindings={props.bindings}
          separated={index > 0}
          onPress={() => props.onOpenTracker(tracker)}
        />
      ))}
    </SettingsSection>
  );
}

function CompactIssueTrackerRow(props: {
  readonly icon: ReactNode;
  readonly tracker: IssueTrackerConnection;
  readonly bindings: IssueTrackerConnectionList["bindings"];
  readonly separated: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const classified = classifyIssueTrackerStatus(props.tracker, props.bindings);
  const label = props.tracker.workspace
    ? `${props.tracker.displayName} · ${props.tracker.workspace}`
    : props.tracker.displayName;

  let statusLabel: string;
  if (classified.status === "linked") {
    statusLabel = gt`${plural(
      { count: classified.linkedCount },
      {
        one: part`${{ count: classified.linkedCount }} project`,
        other: part`${{ count: classified.linkedCount }} projects`,
      },
    )}`;
  } else if (classified.status === "no-projects") {
    statusLabel = gt`No projects linked`;
  } else if (classified.status === "rejected") {
    statusLabel = gt`Credential rejected`;
  } else {
    statusLabel = gt`Not connected`;
  }

  return (
    <CompactSettingsNavRow
      icon={props.icon}
      label={label}
      statusLabel={statusLabel}
      statusTone={classified.tone}
      showStatusDot={classified.tone !== "neutral"}
      separated={props.separated}
      onPress={props.onPress}
    />
  );
}
