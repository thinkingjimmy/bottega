/**
 * [INPUT]: The active draft key and the resolved service for an outgoing request.
 * [OUTPUT]: True if the authorized draft is still current.
 * [POS]: Protect composer submissions from changes while a system alert is open.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { M } from "gt-react-native";
import { appAtomRegistry } from "../../../state/atom-registry";
import { composerDraftsAtom } from "../../../state/use-composer-drafts";
import { aiSharing, type AiRequest } from "./aiSharing";

export function sharingGuard(
  request: AiRequest,
  m: M,
  original: { readonly sharingReceipt?: string | undefined } = {
    sharingReceipt: aiSharing.receipt(request),
  },
) {
  return () => aiSharing.denial(request, m, original);
}

export async function requestDraftSharing(key: string, request: AiRequest) {
  const current = () => appAtomRegistry.get(composerDraftsAtom)[key];
  const draft = current();
  return (await aiSharing.request(request)) && draft === current();
}
