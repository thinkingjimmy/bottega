/**
 * [INPUT]: A project scope with its icon sources, thread count, and saved expansion state.
 * [OUTPUT]: A disclosure row with the project icon and a title aligned with its conversations.
 * [POS]: Shared project header in mobile thread lists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { View } from "react-native";

import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { RowPressable } from "../../../components/ui/RowPressable";
import { saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  PROJECT_FOLDER_HEADER_STYLE,
  PROJECT_FOLDER_ICON_SIZE,
} from "../../threads/thread-list-v2-row-appearance";
import type { ProjectFolderListItem } from "../../threads/threadListV2";

export function ProjectFolderRow({ folder }: { readonly folder: ProjectFolderListItem }) {
  const save = useAtomCommand(saveMobilePreferences);
  const { scope } = folder;
  const project = scope.representative;
  return (
    <RowPressable
      accessibilityLabel={scope.title}
      accessibilityRole="button"
      accessibilityState={{ expanded: folder.expanded }}
      accessibilityValue={{ text: String(folder.count) }}
      className="mt-1 min-h-11 flex-row items-center rounded-xl py-2"
      style={PROJECT_FOLDER_HEADER_STYLE}
      onPress={() => {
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
      }}
    >
      <View className="shrink-0 items-center" style={{ width: PROJECT_FOLDER_ICON_SIZE }}>
        <ProjectFavicon
          environmentId={project.environmentId}
          open={folder.expanded}
          projectTitle={project.title}
          workspaceRoot={project.workspaceRoot}
          faviconPath={project.faviconPath}
          projectIcon={project.projectIcon}
          fallbackProjects={groupIconFallbacks(scope.projects, project)}
          size={PROJECT_FOLDER_ICON_SIZE}
        />
      </View>
      <AppText
        textRole="footnote"
        className="min-w-0 flex-1 font-t3-semibold text-foreground"
        numberOfLines={1}
      >
        {scope.title}
      </AppText>
      <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
        {folder.count}
      </AppText>
      <SymbolView
        name={folder.expanded ? "chevron.down" : "chevron.right"}
        size={12}
        tintColorClassName="accent-icon-muted"
      />
    </RowPressable>
  );
}
