/**
 * [INPUT]: Logical projects, device selection from the shared Space catalog, and environment machine symbols.
 * [OUTPUT]: Native project grid, empty-project menu and detail header.
 * [POS]: A single navigation surface for compact Space and its split sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SpaceProject, SpaceProjects } from "./spaceProjectCatalog";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { part, plural, useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { ProjectFavicon } from "../../../components/ProjectFavicon";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { useEnvironmentSymbol } from "../../../state/environmentSymbol";
import { SpaceCollectionIcon } from "./SpaceArtwork";

function SpaceProjectAvatar({
  project,
  size,
}: {
  readonly project: SpaceProject;
  readonly size: number;
}) {
  return project.title === null ? (
    <SpaceCollectionIcon size={size} />
  ) : (
    <ProjectFavicon
      environmentId={project.environmentId}
      projectTitle={project.title}
      workspaceRoot={project.project?.workspaceRoot}
      faviconPath={project.project?.faviconPath}
      projectIcon={project.project?.projectIcon}
      size={size}
    />
  );
}

function useProjectCount() {
  const gt = useGT();
  return (project: SpaceProject, device?: EnvironmentId | null) => {
    const count = device
      ? (project.devices.find((entry) => entry.environmentId === device)?.itemCount ?? 0)
      : project.itemCount;
    if (!device && count === 0 && project.folderCount > 0) {
      return gt`${plural(
        { count: project.folderCount },
        {
          one: part`${{ count: project.folderCount }} folder`,
          other: part`${{ count: project.folderCount }} folders`,
        },
      )}`;
    }
    return gt`${plural(
      { count },
      {
        one: part`${{ count }} item`,
        other: part`${{ count }} items`,
      },
    )}`;
  };
}

const tile = "items-start gap-2 rounded-2xl py-3 active:opacity-65";
const titleClass = "text-[13px] font-t3-medium text-foreground";

export function SpaceProjectShelf({
  projects,
  onOpen,
}: {
  readonly projects: SpaceProjects;
  readonly onOpen: (project: SpaceProject) => void;
}) {
  const gt = useGT();
  const stats = useProjectCount();
  const count = projects.empty.length;
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-1.5">
        <AppText className="text-[13px] font-t3-medium text-foreground-muted">{gt`Projects`}</AppText>
        <AppText className="text-xs text-foreground-muted">{projects.projectCount}</AppText>
      </View>
      <View className="-me-3 flex-row flex-wrap">
        {projects.populated.map((project) => {
          const title = project.title ?? gt`Uncategorized`;
          return (
            <Pressable
              key={project.key}
              testID={`space-project-row-${project.projectId ?? "personal"}`}
              className={`w-1/3 pe-3 ${tile}`}
              accessibilityRole="button"
              accessibilityLabel={title}
              accessibilityValue={{ text: stats(project) }}
              onPress={() => onOpen(project)}
            >
              <SpaceProjectAvatar project={project} size={42} />
              <View className="w-full items-start gap-0.5">
                <AppText numberOfLines={2} className={titleClass}>
                  {title}
                </AppText>
                <AppText className="text-xs text-foreground-muted">{stats(project)}</AppText>
              </View>
            </Pressable>
          );
        })}
        {count > 0 ? (
          <View className="w-1/3 pe-3">
            <Menu
              actions={projects.empty.map((entry) => ({ id: entry.key, title: entry.title ?? "" }))}
              onPressAction={({ nativeEvent }) => {
                const project = projects.empty.find((entry) => entry.key === nativeEvent.event);
                if (project) onOpen(project);
              }}
            >
              <Pressable
                testID="space-empty-projects"
                className={`w-full ${tile}`}
                accessibilityRole="button"
                accessibilityLabel={gt`Empty projects`}
              >
                <SpaceCollectionIcon empty size={42} />
                <View className="w-full items-start gap-0.5">
                  <AppText numberOfLines={2} className={titleClass}>{gt`Empty projects`}</AppText>
                  <View className="flex-row items-center gap-1">
                    <AppText className="text-xs text-foreground-muted">
                      {gt`${plural(
                        { count },
                        {
                          one: part`${{ count }} project`,
                          other: part`${{ count }} projects`,
                        },
                      )}`}
                    </AppText>
                    <SymbolView
                      name="chevron.down"
                      size={10}
                      tintColorClassName="accent-foreground-muted"
                      type="monochrome"
                    />
                  </View>
                </View>
              </Pressable>
            </Menu>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function SpaceProjectHeader({
  project,
  labels,
  device,
  onDeviceChange,
}: {
  readonly project: SpaceProject;
  readonly labels: ReadonlyMap<EnvironmentId, string>;
  readonly device: EnvironmentId | null;
  readonly onDeviceChange: (id: EnvironmentId | null) => void;
}) {
  const gt = useGT();
  const symbolOf = useEnvironmentSymbol();
  const stats = useProjectCount();
  const count = project.devices.length;
  const summary = device
    ? labels.get(device)
    : count > 1
      ? gt`${plural(
          { count },
          {
            one: part`${{ count }} device`,
            other: part`${{ count }} devices`,
          },
        )}`
      : null;
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        <SpaceProjectAvatar project={project} size={36} />
        <View className="min-w-0 flex-1 gap-0.5">
          <AppText className="text-lg font-t3-semibold text-foreground" numberOfLines={1}>
            {project.title ?? gt`Uncategorized`}
          </AppText>
          <AppText className="text-xs text-foreground-muted">
            {project.projectId === null
              ? gt`Creations made here or in chats without a project.`
              : [stats(project, device), summary].filter(Boolean).join(" · ")}
          </AppText>
        </View>
      </View>
      {count > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-4"
          className="border-b border-border"
          accessibilityLabel={gt`View by device`}
        >
          {[{ environmentId: null, itemCount: project.itemCount }, ...project.devices].map(
            ({ environmentId, itemCount }) => {
              const active = device === environmentId;
              const label = environmentId ? (labels.get(environmentId) ?? environmentId) : gt`All`;
              return (
                <Pressable
                  key={environmentId ?? "all"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  className={`min-h-11 flex-row items-center gap-1 border-b-2 active:opacity-60 ${active ? "border-foreground" : "border-transparent"}`}
                  onPress={() => onDeviceChange(environmentId)}
                >
                  {environmentId ? (
                    <SymbolView
                      name={symbolOf(environmentId)}
                      size={13}
                      tintColorClassName={active ? "accent-foreground" : "accent-foreground-muted"}
                      type="monochrome"
                    />
                  ) : null}
                  <AppText
                    className={
                      active
                        ? "text-[13px] font-t3-semibold text-foreground"
                        : "text-[13px] text-foreground-muted"
                    }
                  >
                    {label}
                  </AppText>
                  <AppText className="text-xs text-foreground-muted">{itemCount}</AppText>
                </Pressable>
              );
            },
          )}
        </ScrollView>
      ) : null}
    </View>
  );
}
