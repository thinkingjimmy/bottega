/**
 * [INPUT]: Card click requests emitted from an embedded ChatView inside the Space workbench.
 * [OUTPUT]: A React context that routes Open Artifact and Base table clicks to Space's middle tab area instead of nesting a right panel.
 * [POS]: Prevents nested preview panels when a conversation opens beside an artifact in Space.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactId, OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext, use } from "react";

export interface SpaceWorkbenchCardTarget {
  readonly openArtifact: (input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly sourceThreadRef?: ScopedThreadRef | undefined;
    readonly itemId?: TurnItemId | undefined;
    readonly title: string;
    readonly type?: OpenArtifactTypeId | undefined;
  }) => void;
  readonly openBase: (input: {
    readonly projectId: ProjectId;
    readonly route: string;
    readonly title: string;
  }) => void;
}

export const SpaceWorkbenchCardTargetContext = createContext<SpaceWorkbenchCardTarget | null>(null);

export function useSpaceWorkbenchCardTarget(): SpaceWorkbenchCardTarget | null {
  return use(SpaceWorkbenchCardTargetContext);
}
