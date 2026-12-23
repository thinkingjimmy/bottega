/**
 * [INPUT]: Stream-reduced per-environment project move states.
 * [OUTPUT]: Reactive Effect Atom store and React hooks for mobile project move write locks and moved-out notices.
 * [POS]: Shared reactive store for AppWebView write locking, AppRouteScreen offline relocation, and thread read-only guards.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { MovedOutProjectNotice, ProjectMoveStatus } from "@t3tools/contracts/bottega";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "../../../state/atom-registry";
import {
  EMPTY_MOBILE_PROJECT_MOVE_STORE_SNAPSHOT,
  isProjectWriteLockedInSnapshot,
  mergeReducedMobileEnvState,
  projectMoveScopeKey,
  type MobileProjectMoveStoreSnapshot,
  type ReducedMobileEnvProjectMoveState,
} from "./mobileProjectMove.logic";

export const mobileProjectMoveStateAtom = Atom.make<MobileProjectMoveStoreSnapshot>(
  EMPTY_MOBILE_PROJECT_MOVE_STORE_SNAPSHOT,
).pipe(Atom.keepAlive, Atom.withLabel("mobile:bottega:project-move:state"));

export function syncMobileEnvironmentProjectMoveState(
  environmentId: EnvironmentId,
  reduced: ReducedMobileEnvProjectMoveState,
): void {
  const current = appAtomRegistry.get(mobileProjectMoveStateAtom);
  appAtomRegistry.set(
    mobileProjectMoveStateAtom,
    mergeReducedMobileEnvState(current, environmentId, reduced),
  );
}

export function resetMobileProjectMoveState(): void {
  appAtomRegistry.set(mobileProjectMoveStateAtom, EMPTY_MOBILE_PROJECT_MOVE_STORE_SNAPSHOT);
}

export function readIsMobileProjectWriteLockedByMove(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): boolean {
  if (!environmentId || !projectId) return false;
  return isProjectWriteLockedInSnapshot(
    appAtomRegistry.get(mobileProjectMoveStateAtom),
    environmentId,
    projectId,
  );
}

export function useMobileProjectMoveStatus(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): ProjectMoveStatus | null {
  return useAtomValue(mobileProjectMoveStateAtom, (state) => {
    if (!environmentId || !projectId) return null;
    return state.activeMovesByKey[projectMoveScopeKey(environmentId, projectId)] ?? null;
  });
}

export function useMobileProjectMovedOutNotice(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): MovedOutProjectNotice | null {
  return useAtomValue(mobileProjectMoveStateAtom, (state) => {
    if (!environmentId || !projectId) return null;
    return state.movedOutByKey[projectMoveScopeKey(environmentId, projectId)] ?? null;
  });
}

export function useIsMobileProjectWriteLockedByMove(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
): boolean {
  return useAtomValue(mobileProjectMoveStateAtom, (state) => {
    if (!environmentId || !projectId) return false;
    return isProjectWriteLockedInSnapshot(state, environmentId, projectId);
  });
}
