/**
 * [INPUT]: A mobile action and the selected computer and model.
 * [OUTPUT]: Platform policy for disclosure and delivery checks.
 * [POS]: Non-iOS behavior. Metro selects aiSharing.ios.ts on Apple devices.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { M } from "gt-react-native";

export interface AiRequest {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly modelSelection?: ModelSelection | undefined;
  readonly purpose?: "conversation" | "app" | "schedule" | "review";
  readonly appId?: string;
  readonly includeQueue?: boolean;
}

export interface MobileAiSharing {
  readonly deferUploads: boolean;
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
  request: async () => true,
  receipt: () => undefined,
  denial: () => null,
  hasGrants: () => false,
  subscribe: () => () => {},
  revoke: () => {},
};
