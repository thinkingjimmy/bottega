/**
 * [INPUT]: An App preview, install, or update error and the user's language.
 * [OUTPUT]: Localized recovery guidance for App release, version and storage failures.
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
        case "unsupported_client":
          return gt`Open this App in Bottega Desktop.`;
        case "not_in_allowlist":
        case "invalid_link":
          return gt`Use a Bottega install link or an official GitHub repository or release link.`;
        case "client_version_too_old":
          return gt`Update Bottega to install this App.`;
        case "not_found":
        case "installation_changed":
          return gt`The installation changed. Review the App details and try again.`;
        case "schema_incompatible":
          return gt`Choose a newer version of the App to open this data.`;
        case "data_unavailable":
          return gt`This dataset is unavailable. Choose another one or create a new one.`;
        case "network_error":
          return gt`Could not reach GitHub Releases. Check the connection and try again.`;
        case "release_not_found":
          return gt`This version is unavailable. Paste the repository link to try the latest version.`;
        case "bundle_invalid":
        case "checksum_mismatch":
          return gt`The App package is invalid or has changed. Check the version and try again.`;
        default:
          return fallback;
      }
    }
    return errorDisplayMessage(cause, messages) ?? fallback;
  };
}
