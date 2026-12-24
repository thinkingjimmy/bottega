/**
 * [INPUT]: An attachment ID and its owning computer's connection.
 * [OUTPUT]: A file ready to attach on another computer, or the reason it could not be read.
 * [POS]: Shares attachment downloads between pasted and stashed composer content.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isAssetAttachmentNotFoundFailure } from "@t3tools/client-runtime/state/attachments";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useMessages } from "gt-react";

import { assetEnvironment } from "~/state/assets";
import { readPreparedConnection } from "~/state/session";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";

export function useDownloadComposerAttachment() {
  const m = useMessages();
  const createAssetUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    refresh: true,
    reportFailure: false,
  });
  return async function downloadComposerAttachment(
    environmentId: EnvironmentId,
    attachment: { readonly attachmentId: string; readonly name: string; readonly mimeType: string },
  ): Promise<
    { status: "verified"; file: File } | { status: "missing" | "failed"; reason: string }
  > {
    const connection = readPreparedConnection(environmentId);
    if (!connection)
      return { status: "failed", reason: m(msg("The environment it came from is not connected.")) };
    const result = await createAssetUrl({
      environmentId,
      input: { resource: { _tag: "attachment", attachmentId: attachment.attachmentId } },
    });
    if (result._tag === "Failure") {
      return isAssetAttachmentNotFoundFailure(squashAtomCommandFailure(result))
        ? { status: "missing", reason: m(msg("The original attachment is no longer available.")) }
        : {
            status: "failed",
            reason: m(msg("The environment it came from is not reachable right now.")),
          };
    }
    const url = resolveAssetUrl(connection.httpBaseUrl, result.value.relativeUrl);
    if (url && new URL(url).origin === new URL(connection.httpBaseUrl).origin) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(60_000),
          redirect: "error",
        });
        if (response.ok) {
          const blob = await response.blob();
          return {
            status: "verified",
            file: new File([blob], attachment.name, { type: attachment.mimeType || blob.type }),
          };
        }
      } catch {
        // A transient download failure leaves the original attachment available for retry.
      }
    }
    return { status: "failed", reason: m(msg("Downloading it from the source failed.")) };
  };
}
