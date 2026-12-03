/**
 * [INPUT]: The thread header bounds, environment label, and mobile workspace and Git actions.
 * [OUTPUT]: An anchored thread details card with grouped rows and expandable actions.
 * [POS]: Shares the desktop-style presentation between the iOS and Android thread headers.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useFocusEffect } from "@react-navigation/native";
import IconBrandGithubFilled from "@tabler/icons-react-native/IconBrandGithubFilled";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useGT, useMessages } from "gt-react-native";
import { use, useCallback, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Pressable,
  ScrollView,
  View,
  type LayoutChangeEvent,
  type ViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "../../../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../../../components/ui/AppSymbol";
import { OverlayPortal } from "../../../../components/ui/OverlayPortal";
import { useBarOverlap } from "../../../../components/ui/useBarInset";
import { useHardwareBack } from "../../../../lib/backHandler";
import { cn } from "../../../../lib/cn";
import type { VerticalHinge } from "../../../../lib/layout";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../../native/native-glass";
import { WindowHingeContext } from "../../../../native/window-hinge-context";
import { PullRequestGlyph } from "../../../pull-requests/pullRequestGlyphs";
import { useAppearancePreferences } from "../../../settings/appearance/AppearancePreferencesProvider";
import {
  threadTerminalActions,
  useThreadGitControlModel,
  type ThreadGitControlsProps,
  type ThreadMenuAction,
} from "../../../threads/ThreadGitControls";

const CARD_WIDTH = 280;
const CARD_MARGIN = 12;
const ROW_CLASS = "min-h-[44px] flex-row items-center gap-2.5 rounded-lg px-2.5 py-1.5";
const GROUP_CLASS = "px-2 py-1.5";

function DetailIcon({ name }: { readonly name: AppSymbolName }) {
  return (
    <SymbolView
      name={name}
      size={16}
      type="monochrome"
      tintColorClassName="accent-foreground-muted"
    />
  );
}

function DetailRow(props: {
  readonly title: string;
  readonly icon: ReactNode;
  readonly accessory?: ReactNode;
  readonly description?: string | undefined;
  readonly comparison?: string | undefined;
  readonly expanded?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly accessibilityHint?: string | undefined;
  readonly onPress?: (() => void) | undefined;
}) {
  const content = (
    <>
      <View
        className="w-[18px] shrink-0 items-center"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {props.icon}
      </View>
      <View className="min-w-0 flex-1">
        <View className="min-w-0 flex-row items-baseline gap-1.5">
          <AppText
            className="min-w-0 shrink font-t3-medium text-sm text-foreground/80"
            numberOfLines={props.comparison ? 1 : 2}
          >
            {props.title}
          </AppText>
          {props.comparison ? (
            <AppText className="shrink text-xs text-foreground-muted" numberOfLines={1}>
              {props.comparison}
            </AppText>
          ) : null}
        </View>
        {props.description ? (
          <AppText className="text-xs text-foreground-muted" numberOfLines={2}>
            {props.description}
          </AppText>
        ) : null}
      </View>
      {props.accessory}
    </>
  );
  return props.onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled, expanded: props.expanded }}
      accessibilityHint={props.accessibilityHint}
      className={cn(
        ROW_CLASS,
        props.disabled ? "opacity-60" : "active:bg-subtle",
        props.expanded && "bg-subtle/50",
      )}
      disabled={props.disabled}
      onPress={props.onPress}
    >
      {content}
    </Pressable>
  ) : (
    <View className={ROW_CLASS}>{content}</View>
  );
}

function DetailActionGroup(props: {
  readonly title: string;
  readonly icon: ReactNode;
  readonly actions: ReadonlyArray<ThreadMenuAction>;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onSelect: (action: () => void) => void;
}) {
  return (
    <>
      <DetailRow
        icon={props.icon}
        title={props.title}
        accessory={<DetailIcon name={props.expanded ? "chevron.up" : "chevron.down"} />}
        expanded={props.expanded}
        onPress={props.onToggle}
      />
      {props.expanded ? (
        <View className="mb-1 ms-4 rounded-lg bg-subtle/50 px-1">
          {props.actions.map((action) => (
            <DetailRow
              key={action.id}
              icon={<DetailIcon name={action.icon} />}
              title={action.title}
              description={action.subtitle}
              disabled={action.disabled}
              onPress={() => props.onSelect(action.onPress)}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

function AnchoredDetailsCard(props: {
  readonly headerRef: RefObject<ViewInstance | null>;
  readonly headerOverlap: number;
  readonly hinge: VerticalHinge | null;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const layerRef = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState<{
    readonly paneLeft: number;
    readonly paneRight: number;
    readonly headerBottom: number;
    readonly width: number;
    readonly height: number;
    readonly windowX: number;
  } | null>(null);
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const header = props.headerRef.current;
    layerRef.current?.measureInWindow((windowX, windowY) => {
      header?.measureInWindow((x, y, width, height) => {
        if (width <= 0) return;
        setFrame({
          paneLeft: x - windowX,
          paneRight: x + width - windowX,
          headerBottom: y + height - windowY,
          width: layout.width,
          height: layout.height,
          windowX,
        });
      });
    });
  };

  let cardStyle;
  if (frame) {
    const right = Math.min(frame.paneRight, frame.width - insets.right) - CARD_MARGIN;
    const hingeEnd = props.hinge ? props.hinge.x + props.hinge.width - frame.windowX : 0;
    const left = Math.max(frame.paneLeft, insets.left, hingeEnd < right ? hingeEnd : 0);
    const width = Math.min(CARD_WIDTH, right - left - CARD_MARGIN);
    const top = Math.max(insets.top, frame.headerBottom + props.headerOverlap) + 6;
    const maxHeight = Math.min(480, frame.height - insets.bottom - top - CARD_MARGIN);
    if (width > 0 && maxHeight > 0) cardStyle = { left: right - width, top, width, maxHeight };
  }

  return (
    <View
      ref={layerRef}
      collapsable={false}
      className="absolute inset-0"
      accessibilityViewIsModal
      onAccessibilityEscape={props.onClose}
      onLayout={measure}
    >
      <Pressable
        className="absolute inset-0"
        accessibilityRole="button"
        accessibilityLabel={gt("Close")}
        onPress={props.onClose}
      />
      {cardStyle ? (
        <View
          className="absolute overflow-hidden rounded-[16px] border border-border bg-sheet"
          style={cardStyle}
        >
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
            {props.children}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

export function ThreadDetailsPopover(props: {
  readonly headerRef: RefObject<ViewInstance | null>;
  readonly environmentLabel?: string | null | undefined;
  readonly projectLabel?: string | null | undefined;
  readonly hasThreadCwd: boolean;
  readonly gitControls: ThreadGitControlsProps;
  readonly onOpenFiles?: (() => void) | undefined;
  readonly onOpenDraftBranches?: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { themeVariables } = useAppearancePreferences();
  const headerOverlap = useBarOverlap();
  const hinge = use(WindowHingeContext);
  const [expanded, setExpanded] = useState<"actions" | "git" | null>(null);
  const { gitControls, onClose, onOpenFiles } = props;
  const selected = useRef(false);
  useFocusEffect(useCallback(() => onClose, [onClose]));
  useHardwareBack(true, () => {
    if (expanded === null) onClose();
    else setExpanded(null);
    return true;
  });

  const select = (action: () => void) => {
    if (selected.current) return;
    selected.current = true;
    onClose();
    action();
  };
  const toggleGroup = (group: "actions" | "git") =>
    setExpanded((current) => (current === group ? null : group));

  const git = useThreadGitControlModel(gitControls);
  const terminalActions = threadTerminalActions(gitControls, messages);
  const workspaceLabel =
    props.environmentLabel || props.projectLabel || (props.hasThreadCwd ? gt("Workspace") : null);
  const showWorkspace = workspaceLabel !== null || terminalActions.length > 0;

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
  const gitActions: ThreadMenuAction[] = [];
  if (git.isRepo) {
    gitActions.push({
      id: "quick-action",
      title: git.quickAction.label,
      subtitle: git.quickActionHint ?? undefined,
      icon: git.quickActionIcon,
      disabled: git.quickAction.disabled,
      onPress: () => void git.runQuickAction(),
    });
  }
  if (gitControls.onMergeBack) {
    gitActions.push({
      id: "merge-back",
      title: gt("Merge back to source"),
      subtitle: gt("Bring this thread's latest turn into its source"),
      icon: PullRequestGlyph.merged,
      onPress: gitControls.onMergeBack,
    });
  }
  if (live) {
    gitActions.push({
      id: "more",
      title: gt("More", { $context: "menu item that opens more git actions" }),
      subtitle: gitControls.tracksRepositories
        ? gt("Commit, branches, repositories")
        : gt("Commit, files, branches"),
      icon: "ellipsis",
      onPress: git.openGitInspector,
    });
  }
  const showChanges = live && !isHidden("diff");
  const branchChanges = status?.branchChanges;
  const workingTree = status?.workingTree;
  const changes =
    branchChanges &&
    (branchChanges.insertions > 0 ||
      branchChanges.deletions > 0 ||
      (workingTree?.insertions === 0 && workingTree.deletions === 0))
      ? branchChanges
      : workingTree;
  const baseRef = changes === branchChanges ? branchChanges?.baseRef : null;
  const comparison = baseRef
    ? gt("vs {ref}", { ref: baseRef })
    : changes && gt("Uncommitted", { $context: "diff section: working tree" });

  return (
    <OverlayPortal>
      <AnchoredDetailsCard
        headerRef={props.headerRef}
        headerOverlap={NATIVE_LIQUID_GLASS_SUPPORTED ? headerOverlap : 0}
        hinge={hinge}
        onClose={onClose}
      >
        {showWorkspace ? (
          <View className={GROUP_CLASS}>
            {workspaceLabel ? (
              <DetailRow
                icon={<DetailIcon name={props.environmentLabel ? "laptopcomputer" : "folder"} />}
                title={workspaceLabel}
                accessory={onOpenFiles ? <DetailIcon name="folder" /> : undefined}
                accessibilityHint={onOpenFiles ? gt("Open files") : undefined}
                onPress={onOpenFiles && (() => select(onOpenFiles))}
              />
            ) : null}
            {terminalActions.length > 0 ? (
              <DetailActionGroup
                icon={<DetailIcon name="wrench.and.screwdriver" />}
                title={gt("Actions")}
                actions={terminalActions}
                expanded={expanded === "actions"}
                onToggle={() => toggleGroup("actions")}
                onSelect={select}
              />
            ) : null}
          </View>
        ) : null}
        {showGit ? (
          <View className={cn(GROUP_CLASS, showWorkspace && "border-t border-border-subtle")}>
            {branchLabel ? (
              <DetailRow
                icon={<DetailIcon name="arrow.triangle.branch" />}
                title={branchLabel}
                accessory={openBranches ? <DetailIcon name="chevron.down" /> : undefined}
                disabled={gitControls.gitOperationLabel !== null}
                onPress={openBranches && (() => select(openBranches))}
              />
            ) : null}
            {gitActions.length > 0 ? (
              <DetailActionGroup
                icon={
                  status?.sourceControlProvider?.kind === "github" ? (
                    <IconBrandGithubFilled
                      size={16}
                      color={themeVariables["--color-foreground-muted"]}
                    />
                  ) : (
                    <DetailIcon name={PullRequestGlyph.pullRequest} />
                  )
                }
                title={git.quickAction.disabled ? gt("Git controls") : git.quickAction.label}
                actions={gitActions}
                expanded={expanded === "git"}
                onToggle={() => toggleGroup("git")}
                onSelect={select}
              />
            ) : null}
            {showChanges ? (
              <DetailRow
                icon={<DetailIcon name="file.diff" />}
                title={gt("Changes", { $context: "diff section: branch changes" })}
                comparison={status?.isRepo ? comparison : undefined}
                accessory={
                  status?.isRepo && changes ? (
                    <View className="shrink-0 flex-row items-center gap-1.5">
                      <AppText
                        className={cn(
                          "font-mono text-xs",
                          changes.insertions > 0
                            ? "text-adaptive-emerald-700-300"
                            : "text-foreground-muted",
                        )}
                      >
                        +{formatDiffCount(changes.insertions)}
                      </AppText>
                      <AppText
                        className={cn(
                          "font-mono text-xs",
                          changes.deletions > 0
                            ? "text-adaptive-rose-700-300"
                            : "text-foreground-muted",
                        )}
                      >
                        -{formatDiffCount(changes.deletions)}
                      </AppText>
                    </View>
                  ) : undefined
                }
                onPress={() => select(git.openReview)}
              />
            ) : null}
          </View>
        ) : null}
      </AnchoredDetailsCard>
    </OverlayPortal>
  );
}
