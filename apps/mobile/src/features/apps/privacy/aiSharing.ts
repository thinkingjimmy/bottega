/**
 * [INPUT]: A mobile action and the selected computer and model.
 * [OUTPUT]: Platform policy for disclosure and delivery checks.
 * [POS]: Non-native fallback. Metro selects aiSharing.native.ts on both mobile platforms.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ApprovedAi, ApprovedQueue } from "@t3tools/contracts/bottega";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { M } from "gt-react-native";

import type { AiRequest } from "./aiSharing.logic";

export type { AiRequest } from "./aiSharing.logic";

export interface MobileAiSharing {
  readonly deferUploads: boolean;
  approval: (request: AiRequest) => ApprovedAi | undefined;
  authorize: (
    request: AiRequest,
  ) => Promise<{ approvedAi?: ApprovedAi; approvedQueue?: ApprovedQueue } | null>;
  reviewModel?: (environmentId: EnvironmentId, projectId: ProjectId) => ModelSelection | undefined;
  request: (request: AiRequest) => Promise<boolean>;
  receipt: (request: AiRequest) => string | undefined;
  denial: (
    request: AiRequest,
    m: M,
    queued?: { readonly sharingReceipt?: string | undefined },
  ) => string | null;
  hasGrants: () => boolean;
  subscribe: (notify: () => void) => () => void;
  revoke: () => void;
}

export const aiSharing: MobileAiSharing = {
  deferUploads: false,
  approval: () => undefined,
  authorize: async () => ({}),
  request: async () => true,
  receipt: () => undefined,
  denial: () => null,
  hasGrants: () => false,
  subscribe: () => () => {},
  revoke: () => {},
};
