/**
 * [INPUT]: A project scope with icon sources, hidden count, status dot, expansion state, proximity topBreak, and optional new-thread target.
 * [OUTPUT]: A lightweight decoupled disclosure row (16pt phone / 14pt sidebar) with inline count + chevron beside the title, contiguous 44px touch targets, and a bare right-edge '+' button.
 * [POS]: Shared project header in mobile thread lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { View, type ViewStyle } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { ThreadSectionDivider } from "./ThreadRowHairline";
import {
  getProjectFolderHeaderPaddingStart,
  PROJECT_FOLDER_HEADER_STYLE,
  PROJECT_FOLDER_ICON_SIZE,
  PROJECT_FOLDER_SIDEBAR_HEADER_STYLE,
  PROJECT_FOLDER_SIDEBAR_ICON_SIZE,
} from "./threadListRowInsets";
import type { ProjectFolderDot, ProjectFolderListItem } from "../../threads/threadList";

const FOLDER_DOT_CLASS_NAME: Record<ProjectFolderDot, string> = {
  attention: "bg-warning-foreground",
  failed: "bg-danger-foreground",
  unread: "bg-adaptive-emerald-600-400",
  working: "bg-adaptive-sky-600-400",
};

const PROJECT_FOLDER_CONTAINER_STYLES = {
  screenFull: {
    marginHorizontal: PROJECT_FOLDER_HEADER_STYLE.marginHorizontal,
  } satisfies ViewStyle,
  // Pull marginEnd to 1pt so a centered 44px '+' button aligns its 14.5pt icon optically to the 16pt right rail.
  screenWithAction: {
    marginStart: PROJECT_FOLDER_HEADER_STYLE.marginHorizontal,
    marginEnd: 1,
  } satisfies ViewStyle,
  sidebarFull: {
    marginHorizontal: PROJECT_FOLDER_SIDEBAR_HEADER_STYLE.marginHorizontal,
  } satisfies ViewStyle,
  sidebarWithAction: {
    marginStart: PROJECT_FOLDER_SIDEBAR_HEADER_STYLE.marginHorizontal,
    marginEnd: 0,
  } satisfies ViewStyle,
};

const PROJECT_FOLDER_DISCLOSURE_STYLES = {
  screenWithAction: {
    paddingStart: getProjectFolderHeaderPaddingStart(false),
    paddingEnd: 8,
    columnGap: PROJECT_FOLDER_HEADER_STYLE.columnGap,
  } satisfies ViewStyle,
  screenFull: {
    paddingStart: getProjectFolderHeaderPaddingStart(false),
    paddingEnd: getProjectFolderHeaderPaddingStart(false),
    columnGap: PROJECT_FOLDER_HEADER_STYLE.columnGap,
  } satisfies ViewStyle,
  sidebarWithAction: {
    paddingStart: getProjectFolderHeaderPaddingStart(true),
    paddingEnd: 6,
    columnGap: PROJECT_FOLDER_SIDEBAR_HEADER_STYLE.columnGap,
  } satisfies ViewStyle,
  sidebarFull: {
    paddingStart: getProjectFolderHeaderPaddingStart(true),
    paddingEnd: getProjectFolderHeaderPaddingStart(true),
    columnGap: PROJECT_FOLDER_SIDEBAR_HEADER_STYLE.columnGap,
  } satisfies ViewStyle,
};

const PRESSED_OPACITY_STYLE = { opacity: 0.6 } satisfies ViewStyle;

export function ProjectFolderRow({
  folder,
  pane = "screen",
  targetProject,
  onNewThreadInProject,
}: {
  readonly folder: ProjectFolderListItem;
  readonly pane?: "screen" | "sidebar";
  readonly targetProject?: EnvironmentProject | undefined;
  readonly onNewThreadInProject?: ((project: EnvironmentProject) => void) | undefined;
}) {
  const gt = useGT();
  const save = useAtomCommand(saveMobilePreferences);
  const { scope } = folder;
  const project = scope.representative;
  const sidebarPane = pane === "sidebar";
  const topBreak = folder.topBreak ?? "first";
  const hasNewThreadAction = Boolean(targetProject && onNewThreadInProject);
  const iconSize = sidebarPane ? PROJECT_FOLDER_SIDEBAR_ICON_SIZE : PROJECT_FOLDER_ICON_SIZE;
  const disclosureStyle = sidebarPane
    ? hasNewThreadAction
      ? PROJECT_FOLDER_DISCLOSURE_STYLES.sidebarWithAction
      : PROJECT_FOLDER_DISCLOSURE_STYLES.sidebarFull
    : hasNewThreadAction
      ? PROJECT_FOLDER_DISCLOSURE_STYLES.screenWithAction
      : PROJECT_FOLDER_DISCLOSURE_STYLES.screenFull;
  const containerStyle = sidebarPane
    ? hasNewThreadAction
      ? PROJECT_FOLDER_CONTAINER_STYLES.sidebarWithAction
      : PROJECT_FOLDER_CONTAINER_STYLES.sidebarFull
    : hasNewThreadAction
      ? PROJECT_FOLDER_CONTAINER_STYLES.screenWithAction
      : PROJECT_FOLDER_CONTAINER_STYLES.screenFull;
  const foregroundClassName = sidebarPane ? "text-drawer-foreground" : "text-foreground";
  const mutedTextClassName = sidebarPane ? "text-drawer-foreground-muted" : "text-foreground-muted";
  const mutedIconTintClassName = sidebarPane
    ? "accent-drawer-foreground-muted"
    : "accent-icon-muted";
  const interactionClassName = sidebarPane ? "bg-thread-hover" : "bg-row-hover";
  const showHiddenCount = !folder.expanded && folder.hiddenCount > 0;
  const folderLabel =
    folder.dot === "attention"
      ? gt`${{ project: scope.title }}, needs you`
      : folder.dot === "failed"
        ? gt`${{ project: scope.title }}, failed`
        : folder.dot === "unread"
          ? gt`${{ project: scope.title }}, done`
          : folder.dot === "working"
            ? gt`${{ project: scope.title }}, working`
            : scope.title;

  const handleToggle = () => {
    void save({
      transform: (current) => {
        const collapsed = current.collapsedProjectGroups ?? [];
        return {
          collapsedProjectGroups: collapsed.includes(scope.key)
            ? collapsed.filter((key) => key !== scope.key)
            : [...collapsed, scope.key],
        };
      },
    });
  };

  return (
    <View>
      {topBreak === "section" ? <ThreadSectionDivider pane={pane} /> : null}
      <View
        className={cn("flex-row items-center", topBreak === "first" && "mt-1")}
        style={containerStyle}
      >
        <RowPressable
          accessibilityLabel={folderLabel}
          accessibilityRole="button"
          accessibilityState={{ expanded: folder.expanded }}
          accessibilityValue={showHiddenCount ? { text: String(folder.hiddenCount) } : undefined}
          className="min-h-[44px] min-w-0 flex-1 flex-row items-center rounded-xl py-2"
          interactionClassName={interactionClassName}
          style={({ pressed }) =>
            pressed ? [disclosureStyle, PRESSED_OPACITY_STYLE] : disclosureStyle
          }
          onPress={handleToggle}
        >
          <View className="shrink-0 items-center" style={{ width: iconSize }}>
            <ProjectFavicon
              environmentId={project.environmentId}
              open={folder.expanded}
              projectTitle={project.title}
              workspaceRoot={project.workspaceRoot}
              faviconPath={project.faviconPath}
              projectIcon={project.projectIcon}
              fallbackProjects={groupIconFallbacks(scope.projects, project)}
              size={iconSize}
            />
          </View>
          <AppText
            textRole={sidebarPane ? "label" : "footnote"}
            className={cn("min-w-0 shrink font-t3-semibold", foregroundClassName)}
            numberOfLines={1}
          >
            {scope.title}
          </AppText>
          {folder.dot !== null ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              className={cn("h-1.5 w-1.5 shrink-0 rounded-full", FOLDER_DOT_CLASS_NAME[folder.dot])}
            />
          ) : null}
          <View className="shrink-0 flex-row items-center gap-1">
            {showHiddenCount ? (
              <AppText
                textRole={sidebarPane ? "caption" : "label"}
                className={cn("tabular-nums", mutedTextClassName)}
              >
                {folder.hiddenCount}
              </AppText>
            ) : null}
            <SymbolView
              name={folder.expanded ? "chevron.down" : "chevron.right"}
              size={sidebarPane ? 10.5 : 11}
              tintColorClassName={mutedIconTintClassName}
              type="monochrome"
            />
          </View>
        </RowPressable>
        {targetProject && onNewThreadInProject ? (
          <RowPressable
            accessibilityLabel={gt`New thread in ${{ project: scope.title }}`}
            accessibilityRole="button"
            className="size-[44px] shrink-0 items-center justify-center rounded-xl"
            interactionClassName={interactionClassName}
            onPress={() => onNewThreadInProject(targetProject)}
            style={({ pressed }) => (pressed ? PRESSED_OPACITY_STYLE : undefined)}
          >
            <SymbolView
              name="plus"
              size={sidebarPane ? 13 : 14.5}
              tintColorClassName={mutedIconTintClassName}
              type="monochrome"
            />
          </RowPressable>
        ) : null}
      </View>
    </View>
  );
}
