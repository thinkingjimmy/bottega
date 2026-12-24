/**
 * [INPUT]: Folder mode flag, open thread key, active draft context, pending tasks, environment permissions, and new-thread callback.
 * [OUTPUT]: Preferred checkout key for list recycling, target project resolver, and swipe-closing new-thread press handler.
 * [POS]: Shares project folder '+' target resolution between HomeScreen and ThreadNavigationSidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { scopedProjectKey } from "../../../lib/scopedEntities";
import type { ActiveNewTask } from "../../../state/active-new-task";
import type { ThreadRowPermissions } from "../../../state/thread-row-permissions";
import { environmentThreadShells } from "../../../state/threads";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import type { HomeProjectScope } from "../../home/homeThreadList";
import {
  resolvePreferredProjectFolderKey,
  resolveProjectFolderNewThreadProject,
} from "./projectFolderRows";

const NULL_PROJECT_KEY_ATOM = Atom.make<string | null>(null);

// Reads the open thread's own quiet shell (including unlisted subagent/delegated threads) and
// returns a primitive key so unrelated shell updates do not re-render the list.
const openThreadProjectKeyAtom = Atom.family((openThreadKey: string) =>
  Atom.make((get): string | null => {
    const openThreadRef = parseScopedThreadKey(openThreadKey);
    if (openThreadRef === null) return null;
    const shell = get(environmentThreadShells.quietThreadShellAtom(openThreadRef));
    return shell ? scopedProjectKey(shell.environmentId, shell.projectId) : null;
  }),
);

export function useProjectFolderHeader(input: {
  readonly enabled: boolean;
  readonly openThreadKey: string | null;
  readonly activeNewTask: ActiveNewTask | null;
  readonly pendingTasks: ReadonlyArray<PendingNewTask>;
  readonly rowPermissionsByEnvironmentId: ReadonlyMap<EnvironmentId, ThreadRowPermissions>;
  readonly onNewThreadInProject: (project: EnvironmentProject) => void;
  readonly onBeforeNewThread?: () => void;
}) {
  const activeOpenThreadKey =
    input.enabled && input.activeNewTask === null ? input.openThreadKey : null;
  const openThreadProjectKey = useAtomValue(
    activeOpenThreadKey === null
      ? NULL_PROJECT_KEY_ATOM
      : openThreadProjectKeyAtom(activeOpenThreadKey),
  );
  const preferredProjectKey = input.enabled
    ? resolvePreferredProjectFolderKey({
        activeNewTask: input.activeNewTask,
        openThreadKey: activeOpenThreadKey,
        openThreadProjectKey,
        pendingTasks: input.pendingTasks,
      })
    : null;
  const { onNewThreadInProject, onBeforeNewThread, rowPermissionsByEnvironmentId } = input;
  return {
    preferredProjectKey,
    resolveTargetProject: (scope: HomeProjectScope): EnvironmentProject | undefined =>
      resolveProjectFolderNewThreadProject({
        scope,
        preferredProjectKey,
        canOperate: (environmentId) =>
          rowPermissionsByEnvironmentId.get(environmentId)?.canOperateThread ?? false,
      }),
    onNewThreadInProject: (project: EnvironmentProject) => {
      onBeforeNewThread?.();
      onNewThreadInProject(project);
    },
  };
}
