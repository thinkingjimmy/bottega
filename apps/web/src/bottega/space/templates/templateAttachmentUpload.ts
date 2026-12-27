/**
 * [INPUT]: Target environment ID, in-memory `TemplateLocalFile` objects, attachment RPC atoms, and prepared HTTP connection metadata.
 * [OUTPUT]: Deferred on-confirm uploader returning `OpenArtifactTemplateAttachmentRef[]` with strict zero-byte upload before confirmation.
 * [POS]: Isolated from `ChatComposer`'s pre-upload queue so files chosen in `TemplateUseDialog` never leave the device until the user confirms creation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { attachmentUploadError } from "@t3tools/client-runtime/state/attachment-uploads";
import { runAttachmentUploadCycle } from "@t3tools/client-runtime/state/attachments";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTemplateAttachmentRef } from "@t3tools/contracts/bottega";
import {
  ChatAttachmentId,
  PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES,
} from "@t3tools/contracts/chatAttachment";
import * as Effect from "effect/Effect";
import {
  classifyComposerAttachmentFile,
  composerFileAttachmentMimeType,
} from "~/components/chat/composerAttachmentFiles";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { attachmentEnvironment } from "~/state/attachments";
import { readEnvironmentScope, readPreparedConnection } from "~/state/session";
import type { TemplateLocalFile } from "./templateForm.logic";

const UPLOAD_TIMEOUT_MS = 5 * 60_000;

export function createTemplateLocalFile(inputKey: string, file: File): TemplateLocalFile {
  const classification = classifyComposerAttachmentFile(file);
  const isSupportedImage =
    classification === "image" &&
    PROVIDER_SEND_TURN_SUPPORTED_IMAGE_MIME_TYPES.some(
      (supported) => supported === file.type.split(";", 1)[0]?.trim().toLowerCase(),
    );
  const mimeType = isSupportedImage
    ? (file.type.split(";", 1)[0]?.trim().toLowerCase() ?? "image/png")
    : composerFileAttachmentMimeType(file);
  const id = randomUUID();
  return {
    id,
    inputKey,
    file,
    name: file.name || "attachment",
    mimeType,
    sizeBytes: file.size,
    type: isSupportedImage ? "image" : "file",
  };
}

function uploadFileBytes(input: {
  readonly url: string;
  readonly file: File;
  readonly mimeType: string;
  readonly signal: AbortSignal;
}): Promise<void> {
  const xhr = new XMLHttpRequest();
  return new Promise<void>((resolve, reject) => {
    xhr.open("POST", input.url, true);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader("Content-Type", input.mimeType);
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Upload rejected (${xhr.status})`));
      }
    });
    xhr.addEventListener("error", () => reject(new Error("Upload failed")));
    xhr.addEventListener("timeout", () => reject(new Error("Upload timed out")));
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")));
    input.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(input.file);
  });
}

export async function uploadTemplateLocalFiles(input: {
  readonly environmentId: EnvironmentId;
  readonly files: ReadonlyArray<TemplateLocalFile>;
  readonly signal?: AbortSignal | undefined;
}): Promise<ReadonlyArray<OpenArtifactTemplateAttachmentRef>> {
  if (input.files.length === 0) return [];
  if (!readEnvironmentScope(input.environmentId, AuthOrchestrationOperateScope)) {
    throw new Error("This connection cannot upload attachments.");
  }

  const uploaded: OpenArtifactTemplateAttachmentRef[] = [];
  for (const item of input.files) {
    if (input.signal?.aborted) {
      throw new Error("Upload cancelled");
    }
    const result = await Effect.runPromise(
      runAttachmentUploadCycle({
        registry: appAtomRegistry,
        createUploadUrl: attachmentEnvironment.createUploadUrl,
        remove: attachmentEnvironment.remove,
        environmentId: input.environmentId,
        upload: {
          ...(item.type === "file" ? { type: "file" as const } : {}),
          name: item.name,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
        },
        resolveUploadUrl: (relativeUrl) => {
          const connection = readPreparedConnection(input.environmentId);
          return connection ? resolveAssetUrl(connection.httpBaseUrl, relativeUrl) : null;
        },
        transport: (url) =>
          Effect.tryPromise({
            try: (signal) =>
              uploadFileBytes({
                url,
                file: item.file,
                mimeType: item.mimeType,
                signal,
              }),
            catch: attachmentUploadError,
          }),
      }),
    );

    if (result.status === "failed") {
      const err = result.error;
      throw err instanceof Error ? err : new Error("Could not upload attachment.");
    }

    uploaded.push({
      inputKey: item.inputKey,
      id: ChatAttachmentId.make(result.attachmentId),
      type: item.type,
      name: item.name,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
    });
  }

  return uploaded;
}
