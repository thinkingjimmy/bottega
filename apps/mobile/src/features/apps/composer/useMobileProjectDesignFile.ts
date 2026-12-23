/**
 * [INPUT]: Mobile environment ID, project ID, optional worktree path, and an activation flag.
 * [OUTPUT]: Reactive boolean indicating whether the active project or worktree root has ./DESIGN.md.
 * [POS]: Drives default Project preset availability for Mobile's Design chip and Bottom Sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useEnvironmentQuery } from "../../../state/query";
import { mobileApps } from "../mobileApps";

export function useMobileProjectDesignFile(
  environmentId: EnvironmentId | null | undefined,
  projectId: ProjectId | null | undefined,
  worktreePath?: string | null,
  enabled = true,
): boolean {
  const query = useEnvironmentQuery(
    enabled && environmentId && projectId
      ? mobileApps.projectDesign({
          environmentId,
          input: {
            projectId,
            ...(worktreePath ? { worktreePath } : {}),
          },
        })
      : null,
  );
  return query.data?.hasDesignFile ?? false;
}
