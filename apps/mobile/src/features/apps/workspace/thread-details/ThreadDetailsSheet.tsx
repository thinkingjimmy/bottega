/**
 * [INPUT]: The thread workspace metadata, mobile diff color overrides, mobile Git/terminal controls, and discovered thread dev server stop actions.
 * [OUTPUT]: A cross-platform native FormSheet presenting Inset Grouped Workspace, Git, and Actions/Terminal sections (including Stop localhost:{port}).
 * [POS]: Replaces the anchored desktop-style thread details popover on iOS and Android thread headers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useFocusEffect } from "@react-navigation/native";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT, useMessages } from "gt-react-native";
import { useCallback, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path, Polyline } from "react-native-svg";
import { useResolveClassNames } from "uniwind";

import { EnvironmentMachineSymbol } from "../../../../components/EnvironmentMachineSymbol";
import type { AppBarMenuItem } from "../../../../components/ui/AppBar.types";
import { SymbolView, type AppSymbolName } from "../../../../components/ui/AppSymbol";
import { AppText } from "../../../../components/ui/AppText";
import { ListSection } from "../../../../components/ui/ListSection";
import { RowPressable } from "../../../../components/ui/RowPressable";
import { Sheet } from "../../../../components/ui/Sheet";
import { cn } from "../../../../lib/cn";
import { NativeScrollView } from "../../../../native/NativeScrollViewMarker";
import { serverEnvironment } from "../../../../state/server";
import { useDiffColorOverrides } from "../../../diffs/useDiffColorOverrides";
import { PullRequestGlyph } from "../../../pull-requests/pullRequestGlyphs";
import { useAppearancePreferences } from "../../../settings/appearance/AppearancePreferencesProvider";
import {
  threadTerminalActions,
  useThreadGitControlModel,
  type ThreadGitControlsProps,
} from "../../../threads/ThreadGitControls";
import { compactMenuStatus } from "../../../threads/ThreadGitControls.logic";
import {
  IOS_SETTINGS_GROUP_RADIUS,
  IosSettingsStyleContext,
} from "../../settings/iosSettingsStyle";
import {
  createSheetDismissCoordinator,
  extractSheetServerActions,
  filterSheetTerminalActions,
  resolveThreadDetailsChanges,
  resolveWorkspaceSummary,
  shouldShowGitQuickActionRow,
} from "./threadDetailsSheet.logic";

const THREAD_DETAILS_INITIAL_DETENT = 0.62;
const ICON_TILE_SIZE = 17;
/** Aligns row hairlines with text after px-4 (16px) + size-8 tile (32px) + gap-3 (12px). */
const DETAIL_ROW_SEPARATOR_INSET = 60;

interface SheetRowItem {
  readonly key: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly titleMono?: boolean | undefined;
  readonly subtitle?: string | undefined;
  readonly subtitleMono?: boolean | undefined;
  readonly trailing?: ReactNode;
  readonly trailingLabel?: string | undefined;
  readonly accessibilityValueText?: string | undefined;
  readonly showChevron?: boolean | undefined;
  readonly destructive?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly accessibilityHint?: string | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly testID?: string | undefined;
}

function TileSymbol(props: {
  readonly name: AppSymbolName;
  readonly destructive?: boolean | undefined;
}) {
  return (
    <SymbolView
      name={props.name}
      size={ICON_TILE_SIZE}
      type="monochrome"
      weight="medium"
      tintColorClassName={props.destructive ? "accent-danger-foreground" : "accent-icon"}
    />
  );
}

function GitBranchTileIcon(props: { readonly color: string }) {
  return (
    <Svg width={ICON_TILE_SIZE} height={ICON_TILE_SIZE} viewBox="0 0 24 24" fill="none">
      <Line
        x1="6"
        y1="3"
        x2="6"
        y2="15"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle
        cx="18"
        cy="6"
        r="3"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle
        cx="6"
        cy="18"
        r="3"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M18 9a9 9 0 0 1-9 9"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FileDiffTileIcon(props: { readonly color: string }) {
  return (
    <Svg width={ICON_TILE_SIZE} height={ICON_TILE_SIZE} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Polyline
        points="14 2 14 8 20 8"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="12"
        y1="11"
        x2="12"
        y2="15"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="10"
        y1="13"
        x2="14"
        y2="13"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="10"
        y1="18"
        x2="14"
        y2="18"
        stroke={props.color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function GithubTileIcon(props: { readonly color: string }) {
  return (
    <Svg width={ICON_TILE_SIZE} height={ICON_TILE_SIZE} viewBox="0 0 24 24" fill={props.color}>
      <Path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.36-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2z" />
    </Svg>
  );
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

function DetailSheetRow(props: {
  readonly item: SheetRowItem;
  readonly separated: boolean;
  readonly rippleColor: string | undefined;
}) {
  const { item } = props;
  const rowContent = (
    <View
      className={cn(
        "min-h-[52px] flex-row items-center gap-3 px-4 py-2.5",
        item.disabled && "opacity-45",
      )}
    >
      <View
        className={cn(
          "size-8 shrink-0 items-center justify-center rounded-[9px]",
          item.destructive ? "bg-danger" : "bg-foreground/[0.08]",
        )}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {item.icon}
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <AppText
          textRole={item.titleMono ? undefined : "body"}
          className={cn(
            item.destructive ? "text-danger-foreground" : "text-foreground",
            item.titleMono ? "font-mono text-sm font-medium" : "font-t3-medium",
          )}
          numberOfLines={2}
        >
          {item.title}
        </AppText>
        {item.subtitle ? (
          <AppText
            textRole="footnote"
            className={cn("text-foreground-muted", item.subtitleMono && "font-mono")}
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            {item.subtitle}
          </AppText>
        ) : null}
      </View>
      {item.trailing || item.showChevron ? (
        <View className="shrink-0 flex-row items-center gap-1.5">
          {item.trailing}
          {item.showChevron ? <DisclosureChevron /> : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      {props.separated ? (
        <View
          pointerEvents="none"
          className="bg-foreground/10"
          style={{
            height: StyleSheet.hairlineWidth,
            marginStart: DETAIL_ROW_SEPARATOR_INSET,
          }}
        />
      ) : null}
      {item.onPress ? (
        <RowPressable
          testID={item.testID}
          accessibilityRole="button"
          accessibilityLabel={[item.title, item.subtitle, item.trailingLabel]
            .filter(Boolean)
            .join(", ")}
          accessibilityValue={
            item.accessibilityValueText ? { text: item.accessibilityValueText } : undefined
          }
          accessibilityHint={item.accessibilityHint}
          accessibilityState={{ disabled: Boolean(item.disabled) }}
          android_ripple={props.rippleColor ? { color: props.rippleColor } : undefined}
          unstable_pressDelay={Platform.OS === "android" ? 50 : undefined}
          disabled={item.disabled}
          className="bg-grouped-card"
          onPress={item.onPress}
        >
          {rowContent}
        </RowPressable>
      ) : (
        <View testID={item.testID} className="bg-grouped-card">
          {rowContent}
        </View>
      )}
    </>
  );
}

export function ThreadDetailsSheet(props: {
  readonly environmentLabel?: string | null | undefined;
  readonly projectLabel?: string | null | undefined;
  readonly cwd?: string | null | undefined;
  readonly hasThreadCwd: boolean;
  readonly gitControls: ThreadGitControlsProps;
  readonly serversMenu?: AppBarMenuItem | null | undefined;
  readonly onOpenFiles?: (() => void) | undefined;
  readonly onOpenDraftBranches?: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const diffColors = useDiffColorOverrides();
  const { themeVariables } = useAppearancePreferences();
  const rippleStyle = useResolveClassNames("bg-subtle-strong");
  const rippleColor =
    typeof rippleStyle.backgroundColor === "string" ? rippleStyle.backgroundColor : undefined;
  const { gitControls, onClose, onOpenFiles } = props;
  const environmentId = EnvironmentId.make(String(gitControls.environmentId));
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const environmentKind = resolveEnvironmentMachineKind(serverConfig ?? null);

  const [sheetOpen, setSheetOpen] = useState(true);
  const [coordinator] = useState(createSheetDismissCoordinator);
  const select = (action: () => void) => {
    coordinator.schedule(action, () => setSheetOpen(false));
  };
  const handleClosed = () => {
    coordinator.settle(onClose);
  };

  useFocusEffect(useCallback(() => onClose, [onClose]));

  const git = useThreadGitControlModel(gitControls);
  const workspace = resolveWorkspaceSummary({
    environmentLabel: props.environmentLabel,
    projectLabel: props.projectLabel,
    cwd: props.cwd,
    hasThreadCwd: props.hasThreadCwd,
    fallbackLabel: gt`Workspace`,
  });

  const live = gitControls.hasThread !== false;
  const status = gitControls.gitStatus;
  const showGit = props.hasThreadCwd && (git.isRepo || gitControls.tracksRepositories === true);
  const branchLabel =
    showGit && (gitControls.currentBranch || status?.isRepo) ? git.currentBranchLabel : null;
  const openBranches = git.isRepo
    ? live
      ? git.openBranches
      : props.onOpenDraftBranches
    : undefined;
  const branchSubtitle =
    gitControls.gitOperationLabel ?? (status ? compactMenuStatus(status, messages) : undefined);

  const showChanges = live && !isHidden("diff");
  const changes = resolveThreadDetailsChanges(status);
  const changesSubtitle = changes
    ? changes.baseRef
      ? gt`vs ${{ ref: changes.baseRef }}`
      : gt({ context: "diff section: working tree" })`Uncommitted`
    : undefined;

  const iconColor = themeVariables["--color-icon"];
  const gitRows: SheetRowItem[] = [];
  if (showGit) {
    if (branchLabel) {
      gitRows.push({
        key: "git-branch",
        testID: "thread-details-branch",
        icon: <GitBranchTileIcon color={iconColor} />,
        title: branchLabel,
        titleMono: true,
        subtitle: branchSubtitle,
        showChevron: Boolean(openBranches),
        disabled: gitControls.gitOperationLabel !== null,
        onPress: openBranches ? () => select(openBranches) : undefined,
      });
    }
    if (showChanges) {
      const changesAccessibilityValue = changes
        ? `+${formatDiffCount(changes.insertions)} -${formatDiffCount(changes.deletions)}`
        : undefined;
      gitRows.push({
        key: "git-changes",
        testID: "thread-details-changes",
        icon: <FileDiffTileIcon color={iconColor} />,
        title: gt({ context: "diff section: branch changes" })`Changes`,
        subtitle: changesSubtitle,
        accessibilityValueText: changesAccessibilityValue,
        trailing: changes ? (
          <View className="flex-row items-center gap-1.5">
            <AppText
              className={cn(
                "font-mono text-xs",
                changes.insertions > 0 ? "text-adaptive-emerald-700-300" : "text-foreground-muted",
              )}
              style={
                diffColors && changes.insertions > 0 ? { color: diffColors.addText } : undefined
              }
            >
              +{formatDiffCount(changes.insertions)}
            </AppText>
            <AppText
              className={cn(
                "font-mono text-xs",
                changes.deletions > 0 ? "text-adaptive-rose-700-300" : "text-foreground-muted",
              )}
              style={
                diffColors && changes.deletions > 0 ? { color: diffColors.deleteText } : undefined
              }
            >
              -{formatDiffCount(changes.deletions)}
            </AppText>
          </View>
        ) : undefined,
        showChevron: true,
        onPress: () => select(git.openReview),
      });
    }
    if (
      shouldShowGitQuickActionRow({
        isRepo: git.isRepo,
        live,
        quickActionDisabled: git.quickAction.disabled,
      })
    ) {
      gitRows.push({
        key: "git-quick-action",
        testID: "thread-details-git-quick-action",
        icon: <TileSymbol name={git.quickActionIcon} />,
        title: git.quickAction.label,
        subtitle: git.quickActionHint ?? undefined,
        disabled: git.quickAction.disabled,
        showChevron: !git.quickAction.disabled,
        onPress: () => select(() => void git.runQuickAction()),
      });
    }
    if (gitControls.onMergeBack) {
      const mergeBack = gitControls.onMergeBack;
      gitRows.push({
        key: "git-merge-back",
        testID: "thread-details-merge-back",
        icon: <TileSymbol name={PullRequestGlyph.merged} />,
        title: gt`Merge back to source`,
        subtitle: gt`Bring this thread's latest turn into its source`,
        showChevron: true,
        onPress: () => select(mergeBack),
      });
    }
    if (live) {
      gitRows.push({
        key: "git-controls",
        testID: "thread-details-git-controls",
        icon:
          status?.sourceControlProvider?.kind === "github" ? (
            <GithubTileIcon color={iconColor} />
          ) : (
            <TileSymbol name={PullRequestGlyph.pullRequest} />
          ),
        title: gt`Git controls`,
        subtitle: gitControls.tracksRepositories
          ? gt`Commit, branches, repositories`
          : gt`Commit, files, branches`,
        showChevron: true,
        onPress: () => select(git.openGitInspector),
      });
    }
  }

  const hasProjectScripts = gitControls.projectScripts.length > 0;
  const terminalActions = filterSheetTerminalActions(
    threadTerminalActions(gitControls, messages),
    hasProjectScripts,
  );
  const serverActions = extractSheetServerActions(props.serversMenu);
  const terminalRows: SheetRowItem[] = [...terminalActions, ...serverActions].map((action) => ({
    key: action.id,
    testID: `thread-details-${action.id}`,
    icon: <TileSymbol name={action.icon} destructive={action.destructive} />,
    title: action.title,
    subtitle: action.subtitle,
    subtitleMono: action.id.startsWith("script-"),
    destructive: action.destructive,
    disabled: action.disabled,
    showChevron: !action.disabled && !action.destructive,
    onPress: () => select(action.onPress),
  }));

  const filesLabel = onOpenFiles
    ? gt({ context: "screen title, workspace files" })`Files`
    : undefined;
  const workspaceRow: SheetRowItem | null = workspace
    ? {
        key: "workspace",
        testID: "thread-details-workspace",
        icon: props.environmentLabel ? (
          <EnvironmentMachineSymbol
            kind={environmentKind}
            size={ICON_TILE_SIZE}
            tintColorClassName="accent-icon"
          />
        ) : (
          <TileSymbol name="folder" />
        ),
        title: workspace.title,
        subtitle: workspace.subtitle,
        trailingLabel: filesLabel,
        trailing: filesLabel ? (
          <AppText textRole="footnote" className="text-foreground-muted">
            {filesLabel}
          </AppText>
        ) : undefined,
        showChevron: Boolean(onOpenFiles),
        accessibilityHint: onOpenFiles ? gt`Open files` : undefined,
        onPress: onOpenFiles ? () => select(onOpenFiles) : undefined,
      }
    : null;

  return (
    <Sheet
      title={gt`Thread details`}
      headerStyle="centered-close"
      open={sheetOpen}
      initialDetent={THREAD_DETAILS_INITIAL_DETENT}
      onClose={handleClosed}
    >
      <IosSettingsStyleContext value>
        <NativeScrollView
          testID="thread-details-sheet"
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-4 px-4 pt-1"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          {workspaceRow ? (
            <ListSection title={gt`Workspace`} radius={IOS_SETTINGS_GROUP_RADIUS}>
              <DetailSheetRow item={workspaceRow} separated={false} rippleColor={rippleColor} />
            </ListSection>
          ) : null}

          {gitRows.length > 0 ? (
            // oxlint-disable-next-line t3code/no-untranslated-copy -- Git is a proper noun matching Git controls.
            <ListSection title="Git" radius={IOS_SETTINGS_GROUP_RADIUS}>
              {gitRows.map((item, index) => (
                <DetailSheetRow
                  key={item.key}
                  item={item}
                  separated={index > 0}
                  rippleColor={rippleColor}
                />
              ))}
            </ListSection>
          ) : null}

          {terminalRows.length > 0 ? (
            <ListSection
              title={hasProjectScripts ? gt`Actions` : gt({ context: "screen title" })`Terminal`}
              radius={IOS_SETTINGS_GROUP_RADIUS}
            >
              {terminalRows.map((item, index) => (
                <DetailSheetRow
                  key={item.key}
                  item={item}
                  separated={index > 0}
                  rippleColor={rippleColor}
                />
              ))}
            </ListSection>
          ) : null}
        </NativeScrollView>
      </IosSettingsStyleContext>
    </Sheet>
  );
}
