/**
 * [INPUT]: An App preview, install, or update error and the user's language.
 * [OUTPUT]: Local recovery guidance for common release failures.
 * [POS]: Shared by the install screen and manual update checks.
 * [PROTOCOL]: Update this header when making changes.
 */
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { InstalledAppError } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";

const isInstalledAppError = Schema.is(InstalledAppError);

export function useAppReleaseError() {
  const gt = useGT();
  const messages = useMessages();
  return (cause: unknown, fallback: string) => {
    if (isInstalledAppError(cause)) {
      switch (cause.code) {
        case "network_error":
          return gt`Could not reach GitHub Releases. Check the connection and try again.`;
        case "release_not_found":
          return gt`This version is unavailable. Paste the repository link to try the latest version.`;
        case "bundle_invalid":
        case "checksum_mismatch":
          return gt`The App package is invalid or has changed. Check the version and try again.`;
      }
    }
    return errorDisplayMessage(cause, messages) ?? fallback;
  };
}
