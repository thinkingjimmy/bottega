/**
 * [INPUT]: An environment ID, project ID, optional worktree path, and enabled toggle.
 * [OUTPUT]: Reactive `./DESIGN.md` detection state backed by the host `openArtifacts.projectDesign` RPC.
 * [POS]: Shared Web/Desktop hook for Chat Composer and Space New Design to default to Project preset when `./DESIGN.md` exists.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactProjectDesignResult } from "@t3tools/contracts/bottega";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { projectDesign } from "../apps/appRpc";

const IDLE_PROJECT_DESIGN = Atom.make<
  AsyncResult.AsyncResult<OpenArtifactProjectDesignResult, unknown>
>(AsyncResult.initial());

export function useProjectDesignFile(input: {
  readonly environmentId: EnvironmentId | null | undefined;
  readonly projectId: ProjectId | null | undefined;
  readonly worktreePath?: string | null | undefined;
  readonly enabled?: boolean;
}): { readonly hasProjectDesignFile: boolean; readonly loading: boolean } {
  const active =
    input.enabled !== false &&
    input.environmentId !== null &&
    input.environmentId !== undefined &&
    input.projectId !== null &&
    input.projectId !== undefined;
  const worktreePath = input.worktreePath?.trim() || null;
  const result = useAtomValue(
    active
      ? projectDesign({
          environmentId: input.environmentId!,
          input: {
            projectId: input.projectId!,
            ...(worktreePath ? { worktreePath } : {}),
          },
        })
      : IDLE_PROJECT_DESIGN,
  );
  if (!active) {
    return { hasProjectDesignFile: false, loading: false };
  }
  if (AsyncResult.isSuccess(result)) {
    return { hasProjectDesignFile: result.value.hasDesignFile, loading: false };
  }
  return {
    hasProjectDesignFile: false,
    loading: AsyncResult.isInitial(result) || AsyncResult.isWaiting(result),
  };
}
