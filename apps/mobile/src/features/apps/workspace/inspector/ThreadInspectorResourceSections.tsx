/**
 * [INPUT]: Thread-associated (and group-aggregated) Artifacts, Pull Requests, Base tables, Subagents, and active Devices plus layout mode (compact sheet vs wide overview).
 * [OUTPUT]: Scheme 2 mobile sheet sections (horizontal artifact preview carousel + single-column grouped Pull Requests/Base/Subagents/Devices) and wide tablet responsive 2-col/1-col sections.
 * [POS]: Shared visual resource sections for ThreadInspectorLauncherSheet and ThreadInspectorOverview.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadDeviceResource } from "@t3tools/client-runtime/bottega/thread-panel-resources";
import {
  normalizeProviderAccentColor,
  resolveProviderInstanceDisplayName,
  shouldShowInstanceBadge,
} from "@t3tools/client-runtime/state/provider-instance-display";
import {
  subagentThreadTarget,
  type SubagentThreadTarget,
  type ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { OrchestrationV2Subagent } from "@t3tools/contracts/orchestrationV2";
import { T, useGT, useMessages, Var } from "gt-react-native";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Path, Rect, Svg } from "react-native-svg";

import { ProviderIcon, ProviderInstanceIcon } from "../../../../components/ProviderIcon";
import { SymbolView, type AppSymbolName } from "../../../../components/ui/AppSymbol";
import { AppText } from "../../../../components/ui/AppText";
import { ListSection } from "../../../../components/ui/ListSection";
import { RowPressable } from "../../../../components/ui/RowPressable";
import { cn } from "../../../../lib/cn";
import { useEnvironmentServerConfig } from "../../../../state/entities";
import type { useLinkedThreadReach } from "../../../../state/linkedThread";
import { useAppearancePreferences } from "../../../settings/appearance/AppearancePreferencesProvider";
import { PullRequestGlyph } from "../../../pull-requests/pullRequestGlyphs";
import {
  resolveSubagentRowPresentation,
  type SubagentRowTone,
} from "../../../threads/threadAgentsPresentation";
import { IOS_SETTINGS_GROUP_RADIUS } from "../../settings/iosSettingsStyle";
import type {
  MobileInspectorArtifactResource,
  MobileInspectorPullRequestResource,
  MobileInspectorPullRequestState,
} from "./groupInspectorResources.logic";
import type { MobileThreadInspectorResources } from "./useThreadInspectorResources";

const PR_STATE_SYMBOL: Record<MobileInspectorPullRequestState, AppSymbolName> = {
  open: PullRequestGlyph.pullRequest,
  draft: PullRequestGlyph.draft,
  merged: PullRequestGlyph.merged,
  closed: PullRequestGlyph.closed,
};

const PR_STATE_TINT_CLASS: Record<MobileInspectorPullRequestState, string> = {
  open: "accent-adaptive-emerald-600-400",
  draft: "accent-foreground-muted",
  merged: "accent-adaptive-indigo-600-300",
  closed: "accent-adaptive-rose-600-400",
};

const ARTIFACT_TYPE_SYMBOLS = {
  design: "rectangle.3.group",
  slides: "display",
  docs: "doc.text",
  whiteboard: "paintbrush.pointed",
  sheets: "tablecells",
  data: "chart.bar.xaxis",
  "design-system": "paintpalette",
  motion: "video",
} as const satisfies Record<OpenArtifactTypeId, AppSymbolName>;

const DOT_TONE_CLASS = {
  working: "bg-adaptive-sky-600-400",
  attention: "bg-adaptive-amber-700-300",
  completed: "bg-adaptive-emerald-600-400",
  failed: "bg-adaptive-rose-600-400",
  stopped: "bg-foreground-muted",
} as const;

const STATUS_TEXT_TONE_CLASS = {
  working: "text-adaptive-sky-600-400",
  attention: "text-adaptive-amber-700-300",
  completed: "text-foreground-muted",
  failed: "text-adaptive-rose-600-400",
  stopped: "text-foreground-muted",
} as const;

/** Aligns grouped row hairlines after px-4 (16px) + 30px avatar + gap-3 (12px). */
const COMPACT_ROW_SEPARATOR_INSET = 58;

type DisplaySubagent = Pick<
  OrchestrationV2Subagent,
  | "threadId"
  | "childThreadId"
  | "model"
  | "modelSelection"
  | "providerInstanceId"
  | "title"
  | "prompt"
  | "status"
  | "result"
> &
  Partial<Pick<OrchestrationV2Subagent, "driver" | "progress" | "remoteChild">>;

function resolveDotTone(tone: SubagentRowTone, attention: boolean): keyof typeof DOT_TONE_CLASS {
  return attention ? "attention" : tone;
}

function DisclosureChevron() {
  return (
    <SymbolView
      name="chevron.right"
      size={14}
      type="monochrome"
      weight="semibold"
      tintColorClassName="accent-chevron"
    />
  );
}

function DevicePlatformBrandIcon(props: {
  readonly platform: "ios" | "android";
  readonly size?: number;
}) {
  const { themeAppearance } = useAppearancePreferences();
  const color = themeAppearance === "dark" ? "#f5f5f5" : "#171717";
  const size = props.size ?? 14;

  if (props.platform === "ios") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          fill={color}
          d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
        />
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="m8 3-1-2m9 2 1-2" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <Path
        fill={color}
        fillRule="evenodd"
        d="M5 10a7 7 0 0 1 14 0H5Zm4-4a.8.8 0 1 0 0 1.6A.8.8 0 0 0 9 6Zm6 0a.8.8 0 1 0 0 1.6A.8.8 0 0 0 15 6Z"
      />
      <Path
        fill={color}
        d="M5 11h14v7a2 2 0 0 1-2 2v2a1.5 1.5 0 0 1-3 0v-2h-4v2a1.5 1.5 0 0 1-3 0v-2a2 2 0 0 1-2-2v-7Z"
      />
      <Rect x={1} y={11} width={3} height={8} rx={1.5} fill={color} />
      <Rect x={20} y={11} width={3} height={8} rx={1.5} fill={color} />
    </Svg>
  );
}

function ArtifactThumbnailStage(props: {
  readonly type: OpenArtifactTypeId | undefined;
  readonly title: string;
}) {
  switch (props.type) {
    case "design":
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full flex-row items-center justify-center gap-1.5 border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[44px] w-[38px] gap-1 rounded-[5px] border border-border bg-screen p-1">
            <View className="h-1 w-full rounded-[2px] bg-foreground/10" />
            <View className="flex-1 flex-row gap-0.5">
              <View className="flex-1 rounded-[2px] bg-foreground/15" />
              <View className="flex-1 rounded-[2px] bg-foreground/15" />
            </View>
          </View>
          <View className="h-[44px] w-[38px] gap-1 rounded-[5px] border border-border bg-screen p-1">
            <View className="h-1 w-2/3 rounded-[2px] bg-foreground/20" />
            <View className="h-1 w-full rounded-[2px] bg-foreground/10" />
            <View className="h-1 w-4/5 rounded-[2px] bg-foreground/10" />
          </View>
          <View className="h-[44px] w-[38px] flex-row gap-0.5 rounded-[5px] border border-border bg-screen p-1">
            <View className="flex-1 rounded-[2px] bg-foreground/10" />
            <View className="w-2 rounded-[2px] bg-foreground/18" />
          </View>
        </View>
      );
    case "docs":
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full items-center justify-center border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[48px] w-full justify-center gap-1 overflow-hidden rounded-md border border-border bg-screen px-2 py-1.5">
            <AppText numberOfLines={1} className="text-[10px] font-t3-semibold text-foreground">
              {props.title}
            </AppText>
            <View className="h-1 w-full rounded-full bg-foreground/12" />
            <View className="h-1 w-3/4 rounded-full bg-foreground/10" />
          </View>
        </View>
      );
    case "slides":
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full items-center justify-center border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[46px] w-[84px] justify-between rounded-md border border-border bg-screen p-2">
            <View className="h-1.5 w-3/5 rounded-full bg-foreground/22" />
            <View className="flex-row gap-1">
              <View className="h-3.5 flex-1 rounded-[3px] bg-foreground/10" />
              <View className="h-3.5 w-5 rounded-[3px] bg-foreground/16" />
            </View>
          </View>
        </View>
      );
    case "sheets":
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full items-center justify-center border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[46px] w-full overflow-hidden rounded-md border border-border bg-screen">
            <View className="h-3.5 flex-row border-b border-border-subtle bg-subtle" />
            <View className="flex-1 flex-row border-b border-border-subtle">
              <View className="flex-1 border-r border-border-subtle" />
              <View className="flex-1 border-r border-border-subtle" />
              <View className="flex-1" />
            </View>
            <View className="flex-1 flex-row">
              <View className="flex-1 border-r border-border-subtle" />
              <View className="flex-1 border-r border-border-subtle" />
              <View className="flex-1" />
            </View>
          </View>
        </View>
      );
    case "data":
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full items-center justify-center border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[46px] w-full flex-row items-end justify-center gap-1.5 rounded-md border border-border bg-screen px-3 py-2">
            <View className="h-2.5 w-2.5 rounded-t-[2px] bg-foreground/12" />
            <View className="h-4.5 w-2.5 rounded-t-[2px] bg-foreground/18" />
            <View className="h-3.5 w-2.5 rounded-t-[2px] bg-foreground/14" />
            <View className="h-6.5 w-2.5 rounded-t-[2px] bg-foreground/26" />
            <View className="h-5 w-2.5 rounded-t-[2px] bg-foreground/20" />
          </View>
        </View>
      );
    default:
      return (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="h-[68px] w-full items-center justify-center border-b border-border-subtle bg-subtle/60 px-2.5 py-2"
        >
          <View className="h-[46px] w-full items-center justify-center rounded-md border border-border bg-screen">
            <SymbolView
              name={props.type ? ARTIFACT_TYPE_SYMBOLS[props.type] : "cube"}
              size={16}
              type="monochrome"
              tintColorClassName="accent-icon-muted"
            />
          </View>
        </View>
      );
  }
}

function useSubagentCardPresentation(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { row, reach } = props;

  const displaySubagent: DisplaySubagent | null =
    row.subagent ??
    (row.childShell !== null
      ? {
          threadId: row.parentThreadId,
          childThreadId: row.childThreadId,
          model: row.childShell.modelSelection.model,
          modelSelection: row.childShell.modelSelection,
          providerInstanceId: row.childShell.providerInstanceId,
          title: row.childShell.title || null,
          prompt: "",
          status: row.status,
          result: null,
        }
      : null);

  const config = useEnvironmentServerConfig(
    displaySubagent?.remoteChild?.environmentId ?? props.environmentId,
  );
  const providers = (config?.providers ?? []).map((candidate) => {
    const rawConfig = config?.settings.providerInstances[candidate.instanceId]?.config;
    const instanceConfig =
      rawConfig !== null && typeof rawConfig === "object"
        ? (rawConfig as Readonly<Record<string, unknown>>)
        : null;
    const agentId = instanceConfig?.source === "local" ? undefined : instanceConfig?.agentId;
    return {
      ...candidate,
      driverKind: candidate.driver,
      accentColor: normalizeProviderAccentColor(candidate.accentColor),
      acpRegistryAgentId: typeof agentId === "string" ? agentId.trim() || undefined : undefined,
    };
  });
  const provider =
    displaySubagent !== null
      ? providers.find((candidate) => candidate.instanceId === displaySubagent.providerInstanceId)
      : undefined;
  const showBadge = provider !== undefined && shouldShowInstanceBadge(provider, providers);
  const driver =
    provider?.driver ??
    (displaySubagent?.remoteChild === undefined ? displaySubagent?.driver : undefined);

  const target: SubagentThreadTarget | null =
    row.subagent !== null
      ? subagentThreadTarget(row.subagent, props.environmentId, reach.ownConnection, reach.isLinked)
      : row.childThreadId !== null
        ? { environmentId: props.environmentId, threadId: row.childThreadId }
        : null;

  const presentation =
    displaySubagent !== null
      ? resolveSubagentRowPresentation(displaySubagent, target !== null, messages)
      : null;
  const attentionKind = row.childShell === null ? null : subagentRequest(row.childShell);
  const attentionLabel =
    attentionKind === "approval"
      ? gt`Needs approval`
      : attentionKind === "user_input"
        ? gt`Needs input`
        : null;
  const dotTone = resolveDotTone(presentation?.tone ?? "working", attentionLabel !== null);
  const statusLabel = attentionLabel ?? presentation?.statusLabel ?? gt`Subagent`;
  const title = presentation?.title ?? gt`Subagent`;

  return {
    target,
    title,
    statusLabel,
    dotTone,
    provider,
    showBadge,
    driver,
  };
}

function SubagentBrandAvatar(props: {
  readonly provider: ReturnType<typeof useSubagentCardPresentation>["provider"];
  readonly showBadge: boolean;
  readonly driver: string | undefined;
  readonly dotTone: keyof typeof DOT_TONE_CLASS;
  readonly size?: "sm" | "md";
  readonly dotBorderClassName?: string;
}) {
  const isSm = props.size === "sm";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn(
        "relative shrink-0 items-center justify-center rounded-full border border-border bg-subtle",
        isSm ? "h-[26px] w-[26px]" : "h-[30px] w-[30px]",
      )}
    >
      {props.showBadge && props.provider ? (
        <ProviderInstanceIcon
          provider={props.provider.driver}
          iconUrl={props.provider.iconUrl}
          size={isSm ? 13 : 15}
          displayName={resolveProviderInstanceDisplayName(props.provider)}
          accentColor={props.provider.accentColor}
          showBadge
        />
      ) : props.driver === undefined ? (
        <SymbolView name="robot" size={isSm ? 13 : 14} tintColorClassName="accent-icon-muted" />
      ) : (
        <ProviderIcon
          provider={props.driver}
          iconUrl={props.provider?.iconUrl}
          size={isSm ? 13 : 15}
        />
      )}
      <View
        className={cn(
          "absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2",
          props.dotBorderClassName ?? "border-grouped-card",
          DOT_TONE_CLASS[props.dotTone],
        )}
      />
    </View>
  );
}

function CompactSubagentRow(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly separated: boolean;
  readonly rippleColor: string | undefined;
  readonly onOpen: (target: SubagentThreadTarget | null, title: string | null) => void;
}) {
  const info = useSubagentCardPresentation({
    environmentId: props.environmentId,
    row: props.row,
    reach: props.reach,
  });

  return (
    <>
      {props.separated ? (
        <View
          pointerEvents="none"
          className="bg-foreground/10"
          style={{
            height: StyleSheet.hairlineWidth,
            marginStart: COMPACT_ROW_SEPARATOR_INSET,
          }}
        />
      ) : null}
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={`${info.title}, ${info.statusLabel}`}
        android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
        unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
        className="bg-grouped-card"
        onPress={() => props.onOpen(info.target, info.title)}
      >
        <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
          <SubagentBrandAvatar
            provider={info.provider}
            showBadge={info.showBadge}
            driver={info.driver}
            dotTone={info.dotTone}
          />
          <AppText
            textRole="body"
            numberOfLines={1}
            className="min-w-0 flex-1 font-t3-medium text-foreground"
          >
            {info.title}
          </AppText>
          <AppText
            textRole="footnote"
            numberOfLines={1}
            className={cn(
              "shrink-0",
              info.dotTone === "attention" || info.dotTone === "working"
                ? "font-t3-medium"
                : undefined,
              STATUS_TEXT_TONE_CLASS[info.dotTone],
            )}
          >
            {info.statusLabel}
          </AppText>
          <DisclosureChevron />
        </View>
      </RowPressable>
    </>
  );
}

function WideSubagentTile(props: {
  readonly environmentId: EnvironmentId;
  readonly row: ThreadSubagentOverviewRow;
  readonly reach: ReturnType<typeof useLinkedThreadReach>;
  readonly twoColumn: boolean;
  readonly onOpen: (target: SubagentThreadTarget | null, title: string | null) => void;
}) {
  const info = useSubagentCardPresentation({
    environmentId: props.environmentId,
    row: props.row,
    reach: props.reach,
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${info.title}, ${info.statusLabel}`}
      onPress={() => props.onOpen(info.target, info.title)}
      style={props.twoColumn ? { width: "48.5%" } : { width: "100%" }}
      className="flex-row items-center gap-2.5 rounded-[11px] bg-subtle px-3 py-2.5 active:opacity-75"
    >
      <SubagentBrandAvatar
        provider={info.provider}
        showBadge={info.showBadge}
        driver={info.driver}
        dotTone={info.dotTone}
        size="sm"
        dotBorderClassName="border-subtle"
      />
      <View className="min-w-0 flex-1 gap-0.5">
        <AppText numberOfLines={1} className="text-[13px] font-t3-medium text-foreground">
          {info.title}
        </AppText>
        <AppText
          numberOfLines={1}
          className={cn("text-[11px]", STATUS_TEXT_TONE_CLASS[info.dotTone])}
        >
          {info.statusLabel}
        </AppText>
      </View>
    </Pressable>
  );
}

function SectionHeaderRow(props: {
  readonly title: string;
  readonly actionLabel?: string | undefined;
  readonly onAction?: (() => void) | undefined;
  readonly horizontalPaddingClass?: string;
}) {
  return (
    <View
      className={cn(
        "flex-row items-center justify-between",
        props.horizontalPaddingClass ?? "px-1.5",
      )}
    >
      <AppText className="text-xs font-t3-medium text-foreground-muted">{props.title}</AppText>
      {props.actionLabel && props.onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={props.onAction}
          hitSlop={8}
          className="flex-row items-center gap-0.5 py-0.5 active:opacity-60"
        >
          <AppText className="text-xs text-foreground-muted">{props.actionLabel}</AppText>
          <SymbolView
            name="chevron.right"
            size={11}
            type="monochrome"
            weight="semibold"
            tintColorClassName="accent-chevron"
          />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Portrait FormSheet resource sections: horizontal artifact carousel + grouped Base, Subagents, Devices. */
export function CompactLauncherResourceSections(props: {
  readonly environmentId: EnvironmentId;
  readonly resources: MobileThreadInspectorResources;
  readonly showAllBase: boolean;
  readonly rippleColor: string | undefined;
  readonly onOpenAllSubagents: () => void;
}) {
  const gt = useGT();
  const { artifacts, pullRequests, baseTables, subagentRows, subagentsTotalCount, devices, reach } =
    props.resources;

  return (
    <View className="gap-4.5">
      {/* Artifacts — horizontal scrollable visual preview cards */}
      {artifacts.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow title={gt`Artifacts`} horizontalPaddingClass="px-5.5" />
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row gap-2.5 px-4"
          >
            {artifacts.map((artifact: MobileInspectorArtifactResource) => (
              <Pressable
                key={artifact.key}
                accessibilityRole="button"
                accessibilityLabel={
                  artifact.sourceThreadTitle
                    ? `${artifact.title}, ${artifact.sourceThreadTitle}`
                    : artifact.title
                }
                onPress={() => props.resources.openArtifact(artifact)}
                className="w-[164px] overflow-hidden rounded-2xl bg-grouped-card active:opacity-80"
              >
                <ArtifactThumbnailStage type={artifact.artifactType} title={artifact.title} />
                <View className="min-h-[40px] flex-row items-center gap-2 px-3 py-2">
                  <SymbolView
                    name={
                      artifact.artifactType ? ARTIFACT_TYPE_SYMBOLS[artifact.artifactType] : "cube"
                    }
                    size={14}
                    type="monochrome"
                    weight="medium"
                    tintColorClassName="accent-icon-muted"
                  />
                  <View className="min-w-0 flex-1">
                    <AppText
                      numberOfLines={1}
                      className="text-[13px] font-t3-medium text-foreground"
                    >
                      {artifact.title}
                    </AppText>
                    {artifact.sourceThreadTitle ? (
                      <AppText numberOfLines={1} className="text-[11px] text-foreground-muted">
                        {artifact.sourceThreadTitle}
                      </AppText>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Pull requests — aggregated across all threads in the group */}
      {pullRequests.length > 0 ? (
        <View className="gap-2 px-4">
          <SectionHeaderRow title={gt`Pull requests`} />
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {pullRequests.map((pr: MobileInspectorPullRequestResource, index) => {
              const detail = [pr.numberLabel, pr.sourceThreadTitle]
                .filter((value): value is string => Boolean(value))
                .join(" · ");
              return (
                <View key={pr.key}>
                  {index > 0 ? (
                    <View
                      pointerEvents="none"
                      className="bg-foreground/10"
                      style={{
                        height: StyleSheet.hairlineWidth,
                        marginStart: COMPACT_ROW_SEPARATOR_INSET,
                      }}
                    />
                  ) : null}
                  <RowPressable
                    testID={`inspector-group-pr-${pr.link.number}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${pr.title}, ${detail}`}
                    android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
                    unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                    className="bg-grouped-card"
                    onPress={() => props.resources.openPullRequest(pr)}
                  >
                    <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                      <View
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        className="h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-foreground/[0.07]"
                      >
                        <SymbolView
                          name={PR_STATE_SYMBOL[pr.state]}
                          size={15}
                          type="monochrome"
                          weight="medium"
                          tintColorClassName={PR_STATE_TINT_CLASS[pr.state]}
                        />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <AppText
                          textRole="body"
                          numberOfLines={1}
                          className="font-t3-medium text-foreground"
                        >
                          {pr.title}
                        </AppText>
                        <AppText
                          textRole="footnote"
                          numberOfLines={1}
                          className="text-foreground-muted"
                        >
                          {detail}
                        </AppText>
                      </View>
                      <DisclosureChevron />
                    </View>
                  </RowPressable>
                </View>
              );
            })}
          </ListSection>
        </View>
      ) : null}

      {/* Base — single-column iOS grouped card with "All ›" */}
      {baseTables.length > 0 ? (
        <View className="gap-2 px-4">
          <SectionHeaderRow
            title={gt`Base`}
            actionLabel={props.showAllBase && props.resources.projectId ? gt`All` : undefined}
            onAction={
              props.showAllBase && props.resources.projectId
                ? props.resources.openAllBase
                : undefined
            }
          />
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {baseTables.map((table, index) => (
              <View key={table.key}>
                {index > 0 ? (
                  <View
                    pointerEvents="none"
                    className="bg-foreground/10"
                    style={{
                      height: StyleSheet.hairlineWidth,
                      marginStart: COMPACT_ROW_SEPARATOR_INSET,
                    }}
                  />
                ) : null}
                <RowPressable
                  accessibilityRole="button"
                  accessibilityLabel={table.tableName}
                  android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
                  unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                  className="bg-grouped-card"
                  onPress={() => props.resources.openBaseTable(table)}
                >
                  <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      className="h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] bg-foreground/[0.07]"
                    >
                      <SymbolView
                        name="tablecells"
                        size={15}
                        type="monochrome"
                        weight="medium"
                        tintColorClassName="accent-icon"
                      />
                    </View>
                    <AppText
                      textRole="body"
                      numberOfLines={1}
                      className="min-w-0 flex-1 font-t3-medium text-foreground"
                    >
                      {table.tableName}
                    </AppText>
                    <DisclosureChevron />
                  </View>
                </RowPressable>
              </View>
            ))}
          </ListSection>
        </View>
      ) : null}

      {/* Subagents — single-column iOS grouped card with real Agent brand avatars + "All (N) ›" */}
      {subagentRows.length > 0 ? (
        <View className="gap-2 px-4">
          <SectionHeaderRow
            title={gt`Subagents`}
            actionLabel={gt`All (${{ count: subagentsTotalCount }})`}
            onAction={props.onOpenAllSubagents}
          />
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {subagentRows.map((row, index) => (
              <CompactSubagentRow
                key={row.key}
                environmentId={props.environmentId}
                row={row}
                reach={reach}
                separated={index > 0}
                rippleColor={props.rippleColor}
                onOpen={props.resources.openSubagent}
              />
            ))}
          </ListSection>
        </View>
      ) : null}

      {/* Devices — independent running devices with Apple/Android brand icons */}
      {devices.length > 0 ? (
        <View className="gap-2 px-4">
          <SectionHeaderRow title={gt`Devices`} />
          <ListSection radius={IOS_SETTINGS_GROUP_RADIUS}>
            {devices.map((device: ThreadDeviceResource, index) => (
              <View key={device.key}>
                {index > 0 ? (
                  <View
                    pointerEvents="none"
                    className="bg-foreground/10"
                    style={{
                      height: StyleSheet.hairlineWidth,
                      marginStart: COMPACT_ROW_SEPARATOR_INSET,
                    }}
                  />
                ) : null}
                <RowPressable
                  accessibilityRole="button"
                  accessibilityLabel={[device.name, device.version].filter(Boolean).join(", ")}
                  android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
                  unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
                  className="bg-grouped-card"
                  onPress={() => props.resources.openDevice(device)}
                >
                  <View className="min-h-[50px] flex-row items-center gap-3 px-4 py-2.5">
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      className="relative h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border border-border bg-subtle"
                    >
                      <DevicePlatformBrandIcon platform={device.platform} size={15} />
                      <View className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-grouped-card bg-adaptive-emerald-600-400" />
                    </View>
                    <AppText
                      textRole="body"
                      numberOfLines={1}
                      className="min-w-0 flex-1 font-t3-medium text-foreground"
                    >
                      {device.name}
                    </AppText>
                    <AppText
                      textRole="footnote"
                      numberOfLines={1}
                      className="shrink-0 font-t3-medium text-adaptive-emerald-700-300"
                    >
                      {device.version ?? gt({ context: "device status" })`Running`}
                    </AppText>
                    <DisclosureChevron />
                  </View>
                </RowPressable>
              </View>
            ))}
          </ListSection>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Wide tablet / foldable third-column overview resource sections:
 * Adapts between 2 columns (wide) and 1 column (narrow), matching PC's third-column design.
 */
export function WideOverviewResourceSections(props: {
  readonly environmentId: EnvironmentId;
  readonly resources: MobileThreadInspectorResources;
  readonly twoColumn: boolean;
  readonly onOpenAllSubagents: () => void;
}) {
  const gt = useGT();
  const { artifacts, pullRequests, baseTables, subagentRows, subagentsTotalCount, devices, reach } =
    props.resources;

  return (
    <View className="w-full gap-4.5">
      {/* Artifacts — ONLY category with visual preview cards */}
      {artifacts.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow title={gt`Artifacts`} horizontalPaddingClass="px-0.5" />
          <View className="flex-row flex-wrap gap-2">
            {artifacts.map((artifact) => (
              <Pressable
                key={artifact.key}
                accessibilityRole="button"
                accessibilityLabel={
                  artifact.sourceThreadTitle
                    ? `${artifact.title}, ${artifact.sourceThreadTitle}`
                    : artifact.title
                }
                onPress={() => props.resources.openArtifact(artifact)}
                style={props.twoColumn ? { width: "48.5%" } : { width: "100%" }}
                className="overflow-hidden rounded-xl border border-border bg-screen active:opacity-80"
              >
                <ArtifactThumbnailStage type={artifact.artifactType} title={artifact.title} />
                <View className="flex-row items-center gap-1.5 px-2.5 py-2">
                  <SymbolView
                    name={
                      artifact.artifactType ? ARTIFACT_TYPE_SYMBOLS[artifact.artifactType] : "cube"
                    }
                    size={13}
                    type="monochrome"
                    weight="medium"
                    tintColorClassName="accent-icon-muted"
                  />
                  <View className="min-w-0 flex-1">
                    <AppText numberOfLines={1} className="text-xs font-t3-medium text-foreground">
                      {artifact.title}
                    </AppText>
                    {artifact.sourceThreadTitle ? (
                      <AppText numberOfLines={1} className="text-[11px] text-foreground-muted">
                        {artifact.sourceThreadTitle}
                      </AppText>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Pull requests — aggregated across all threads in the group */}
      {pullRequests.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow title={gt`Pull requests`} horizontalPaddingClass="px-0.5" />
          <View className="flex-row flex-wrap gap-2">
            {pullRequests.map((pr) => {
              const detail = [pr.numberLabel, pr.sourceThreadTitle]
                .filter((value): value is string => Boolean(value))
                .join(" · ");
              return (
                <Pressable
                  key={pr.key}
                  testID={`inspector-wide-group-pr-${pr.link.number}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${pr.title}, ${detail}`}
                  onPress={() => props.resources.openPullRequest(pr)}
                  style={props.twoColumn ? { width: "48.5%" } : { width: "100%" }}
                  className="flex-row items-center gap-2.5 rounded-[11px] bg-subtle px-3 py-2.5 active:opacity-75"
                >
                  <SymbolView
                    name={PR_STATE_SYMBOL[pr.state]}
                    size={15}
                    type="monochrome"
                    weight="medium"
                    tintColorClassName={PR_STATE_TINT_CLASS[pr.state]}
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <AppText
                      numberOfLines={1}
                      className="text-[13px] font-t3-medium text-foreground"
                    >
                      {pr.title}
                    </AppText>
                    <AppText numberOfLines={1} className="text-[11px] text-foreground-muted">
                      {detail}
                    </AppText>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Base — concise flat tiles (no "All" entry in wide desktop/tablet Base) */}
      {baseTables.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow title={gt`Base`} horizontalPaddingClass="px-0.5" />
          <View className="flex-row flex-wrap gap-2">
            {baseTables.map((table) => (
              <Pressable
                key={table.key}
                accessibilityRole="button"
                accessibilityLabel={table.tableName}
                onPress={() => props.resources.openBaseTable(table)}
                style={props.twoColumn ? { width: "48.5%" } : { width: "100%" }}
                className="flex-row items-center gap-2.5 rounded-[11px] bg-subtle px-3 py-2.5 active:opacity-75"
              >
                <SymbolView
                  name="tablecells"
                  size={15}
                  type="monochrome"
                  weight="medium"
                  tintColorClassName="accent-icon"
                />
                <AppText
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-[13px] font-t3-medium text-foreground"
                >
                  {table.tableName}
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Subagents — concise flat tiles with real Agent brand icons + "All (N) ›" */}
      {subagentRows.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow
            title={gt`Subagents`}
            actionLabel={gt`All (${{ count: subagentsTotalCount }})`}
            onAction={props.onOpenAllSubagents}
            horizontalPaddingClass="px-0.5"
          />
          <View className="flex-row flex-wrap gap-2">
            {subagentRows.map((row) => (
              <WideSubagentTile
                key={row.key}
                environmentId={props.environmentId}
                row={row}
                reach={reach}
                twoColumn={props.twoColumn}
                onOpen={props.resources.openSubagent}
              />
            ))}
          </View>
        </View>
      ) : null}

      {/* Devices — independent running devices with Apple/Android brand icons */}
      {devices.length > 0 ? (
        <View className="gap-2">
          <SectionHeaderRow title={gt`Devices`} horizontalPaddingClass="px-0.5" />
          <View className="flex-row flex-wrap gap-2">
            {devices.map((device) => (
              <Pressable
                key={device.key}
                accessibilityRole="button"
                accessibilityLabel={[device.name, device.version].filter(Boolean).join(", ")}
                onPress={() => props.resources.openDevice(device)}
                style={props.twoColumn ? { width: "48.5%" } : { width: "100%" }}
                className="flex-row items-center gap-2.5 rounded-[11px] bg-subtle px-3 py-2.5 active:opacity-75"
              >
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  className="relative h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border border-border bg-screen"
                >
                  <DevicePlatformBrandIcon platform={device.platform} size={13} />
                  <View className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-subtle bg-adaptive-emerald-600-400" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <AppText numberOfLines={1} className="text-[13px] font-t3-medium text-foreground">
                    {device.name}
                  </AppText>
                  <AppText numberOfLines={1} className="text-[11px] text-adaptive-emerald-700-300">
                    {device.version ? (
                      <T context="device status">
                        <Var>{device.version}</Var> · Running
                      </T>
                    ) : (
                      <T context="device status">Running</T>
                    )}
                  </AppText>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
