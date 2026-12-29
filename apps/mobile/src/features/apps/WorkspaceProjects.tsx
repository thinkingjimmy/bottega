/**
 * [INPUT]: Paired projects, the App directory, the thread list, and optional catalog navigation.
 * [OUTPUT]: Per-project shortcuts, an App catalog fetched once per host, and access to conversations.
 * [POS]: Used by the phone workspace and the tablet sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, baseTableRoute, type AppSummary } from "@t3tools/contracts/bottega";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { createContext, use, useState, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppIcon } from "./AppIcon";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { uuidv4 } from "../../lib/uuid";
import { useProjects } from "../../state/entities";
import { mobilePreferencesAtom } from "../../state/preferences";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { useWorkspaceState } from "../../state/workspace";
import { useWorkspaceTabs } from "../layout/workspace/WorkspaceTabsContext";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useSelectWorkspaceTab } from "../layout/workspace/useSelectWorkspaceTab";
import { openSettings } from "../settings/settings-navigation";
import { DeveloperApps } from "./DeveloperApps";
import { mobileApps } from "./mobileApps";

const ProjectCatalogContext = createContext<(() => void) | null>(null);

export function useWorkspaceProjectCatalog() {
  return use(ProjectCatalogContext);
}

export function WorkspaceProjects({
  catalog,
  children,
  threadsFirst = false,
}: {
  readonly catalog?: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };
  readonly children: ReactNode;
  readonly threadsFirst?: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const projects = useProjects();
  const workspace = useWorkspaceTabs();
  const selectWorkspaceTab = useSelectWorkspaceTab();
  const { state } = useWorkspaceState();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const spacePinned = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.spacePinned === true
    : false;
  const headerOverlap = useBarOverlap();
  const insets = useSafeAreaInsets();
  const [localCatalogOpen, setLocalCatalogOpen] = useState(!threadsFirst);
  const catalogOpen = catalog?.open ?? localCatalogOpen;
  const setCatalogOpen = catalog?.onOpenChange ?? setLocalCatalogOpen;
  const [projectsButtonHeight, setProjectsButtonHeight] = useState(40);
  const searchMode = workspace?.state.tabs.threads.searchMode;
  const showsSearch = searchMode !== undefined && searchMode !== "resting";
  // bottega: The thread list supplies the entry point to the project catalog.
  if (threadsFirst && (!catalogOpen || showsSearch)) {
    return (
      <ProjectCatalogContext value={() => setCatalogOpen(true)}>{children}</ProjectCatalogContext>
    );
  }
  const projectsByHost = new Map<EnvironmentId, EnvironmentProject[]>();
  for (const project of projects) {
    const group = projectsByHost.get(project.environmentId);
    if (group) group.push(project);
    else projectsByHost.set(project.environmentId, [project]);
  }

  return (
    <View className="min-h-0 flex-1 bg-screen">
      {!catalogOpen || showsSearch ? (
        <View className="flex-1" style={{ paddingTop: projectsButtonHeight }}>
          {children}
          <View
            className="absolute inset-x-0 z-10 items-start bg-screen px-4 pb-2"
            style={{ top: headerOverlap }}
            onLayout={({ nativeEvent }) => setProjectsButtonHeight(nativeEvent.layout.height)}
          >
            <Button
              label={gt`Projects and Apps`}
              icon="square.grid.2x2"
              size="compact"
              onPress={() => {
                workspace?.cancelSearch("threads");
                setCatalogOpen(true);
              }}
            />
          </View>
        </View>
      ) : (
        <>
          <ScreenScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerClassName="gap-4 px-4 pb-24 pt-3"
            contentContainerStyle={
              threadsFirst && Platform.OS === "android"
                ? { paddingTop: insets.top + 12 }
                : undefined
            }
          >
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <AppText className="text-2xl font-t3-bold text-foreground">
                {gt`Projects and Apps`}
              </AppText>
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label={gt`Apps`}
                  size="compact"
                  onPress={() => navigation.navigate("BottegaApps")}
                />
                <Button label={gt`Threads`} size="compact" onPress={() => setCatalogOpen(false)} />
                <Button
                  label={gt`Connections`}
                  size="compact"
                  tone="text"
                  onPress={() => openSettings(navigation, "SettingsEnvironments")}
                />
              </View>
            </View>
            {spacePinned ? (
              <AppRow
                testID="workspace-pinned-space"
                label={gt`Space`}
                builtIn
                pinned
                onPress={() => {
                  setCatalogOpen(false);
                  selectWorkspaceTab("space");
                }}
              />
            ) : null}
            {projects.length ? (
              Array.from(projectsByHost, ([environmentId, hostProjects]) => (
                <HostApps
                  key={environmentId}
                  environmentId={environmentId}
                  projects={hostProjects}
                />
              ))
            ) : state.hasConnections ? (
              <View className="gap-3">
                <AppText className="text-foreground-muted">
                  {gt`Projects appear here when a computer is connected.`}
                </AppText>
                <Button label={gt`New project`} onPress={() => navigation.navigate("AddProject")} />
              </View>
            ) : (
              <View className="gap-3">
                <AppText className="text-foreground-muted">
                  {gt`Connect to a computer to see its projects.`}
                </AppText>
                <Button
                  label={gt`Connect a computer`}
                  // bottega: Route to unified Connect page when non-account pairing is hidden.
                  onPress={() =>
                    openSettings(
                      navigation,
                      isHidden("non-account-pairing")
                        ? "SettingsEnvironments"
                        : "SettingsEnvironmentNew",
                    )
                  }
                />
              </View>
            )}
            {state.hasConnections ? <DeveloperApps /> : null}
          </ScreenScrollView>
        </>
      )}
    </View>
  );
}

function HostApps({
  environmentId,
  projects,
}: {
  readonly environmentId: EnvironmentId;
  readonly projects: readonly EnvironmentProject[];
}) {
  const gt = useGT();
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const apps = useEnvironmentQuery(
    canRead ? mobileApps.appList({ environmentId, input: {} }) : null,
  );
  const appsByProject = new Map<string, AppSummary[]>();
  for (const app of apps.data ?? []) {
    const group = appsByProject.get(app.projectId);
    if (group) group.push(app);
    else appsByProject.set(app.projectId, [app]);
  }
  return (
    <>
      {projects.map((project) => (
        <ProjectApps
          key={project.id}
          project={project}
          canRead={canRead}
          apps={appsByProject.get(project.id) ?? []}
        />
      ))}
      {apps.isPending && apps.data === null ? <AppActivityIndicator /> : null}
      {apps.error ? <Button label={gt`Try again`} size="compact" onPress={apps.refresh} /> : null}
    </>
  );
}

function ProjectApps({
  project,
  canRead,
  apps,
}: {
  readonly project: EnvironmentProject;
  readonly canRead: boolean;
  readonly apps: readonly AppSummary[];
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const { environmentId, id } = project;
  const open = (
    appId: string,
    route?: string,
    options?: {
      readonly tableId?: string;
      readonly tableName?: string;
      readonly appName?: string;
    },
  ) =>
    navigation.navigate("BottegaApp", {
      environmentId,
      projectId: id,
      appId,
      ...(route ? { route } : {}),
      ...(options?.tableId ? { tableId: options.tableId } : {}),
      ...(options?.tableName ? { tableName: options.tableName } : {}),
      ...(options?.appName ? { appName: options.appName } : {}),
      projectName: project.title,
    });
  const baseApp = apps.find((app) => app.appId === BOTTEGA_BASE_APP_ID);
  const pinnedTables = baseApp?.baseTablePins;
  const projectApps = apps.filter((app) => !app.builtIn);

  return (
    <View className="gap-2 rounded-2xl border border-border bg-surface px-3 py-2">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <AppText className="min-w-0 shrink text-lg font-t3-semibold text-foreground">
          {project.title}
        </AppText>
        <Button
          label={gt`New thread`}
          size="compact"
          tone="text"
          onPress={() =>
            selectDetail({
              name: "Thread",
              params: {
                draft: { requestId: uuidv4(), environmentId, projectId: id, title: project.title },
              },
            })
          }
        />
      </View>
      {canRead ? (
        <>
          <AppRow
            testID={`bottega-app-${id}-${BOTTEGA_BASE_APP_ID}`}
            label={gt`Base`}
            builtIn
            pinned={baseApp?.pinned}
            onPress={() => open(BOTTEGA_BASE_APP_ID)}
          />
          {pinnedTables?.map((table) => {
            const tableId = baseApp?.baseTablePinIds?.[table];
            return (
              <AppRow
                key={table}
                label={table}
                builtIn
                pinned
                onPress={() =>
                  open(BOTTEGA_BASE_APP_ID, baseTableRoute(table), {
                    ...(tableId ? { tableId } : {}),
                    tableName: table,
                  })
                }
              />
            );
          })}
          {projectApps
            .filter((app) => app.pinned)
            .map((app) => (
              <AppRow
                key={app.appId}
                testID={`bottega-app-${id}-${app.appId}`}
                icon={app.icon}
                label={app.name}
                pinned
                onPress={() => open(app.appId, undefined, { appName: app.name })}
              />
            ))}
          {projectApps.length > 0 ? (
            <View className="gap-2">
              <Pressable
                testID={`bottega-catalog-${id}`}
                accessibilityRole="button"
                accessibilityState={{ expanded: catalogOpen }}
                className="min-h-11 flex-row items-center justify-between gap-2 px-3"
                onPress={() => setCatalogOpen(!catalogOpen)}
              >
                <AppText className="font-t3-medium text-foreground">{gt`All Apps`}</AppText>
                <SymbolView
                  name={catalogOpen ? "chevron.down" : "chevron.right"}
                  size={13}
                  tintColorClassName="accent-foreground-muted"
                />
              </Pressable>
              {catalogOpen
                ? projectApps.map((app) => (
                    <AppRow
                      key={app.appId}
                      testID={`bottega-catalog-${id}-${app.appId}`}
                      icon={app.icon}
                      label={app.name}
                      onPress={() => {
                        setCatalogOpen(false);
                        open(app.appId, undefined, { appName: app.name });
                      }}
                    />
                  ))
                : null}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function AppRow({
  icon,
  label,
  builtIn,
  pinned,
  onPress,
  testID,
}: {
  readonly testID?: string;
  readonly label: string;
  readonly icon?: string;
  readonly builtIn?: boolean;
  readonly pinned?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="min-h-12 flex-row items-center gap-3 rounded-xl bg-subtle px-3 active:opacity-70"
    >
      {icon ? (
        <AppIcon icon={icon} size="small" />
      ) : (
        <SymbolView
          name={builtIn ? "square.grid.2x2" : "doc.text"}
          size={18}
          tintColorClassName="accent-icon"
        />
      )}
      <AppText className="flex-1 font-t3-medium text-foreground">{label}</AppText>
      {pinned ? <SymbolView name="pin" size={13} tintColorClassName="accent-icon" /> : null}
      <SymbolView name="chevron.right" size={13} tintColorClassName="accent-foreground-muted" />
    </Pressable>
  );
}
