/**
 * [INPUT]: A selection kept by its original client and the text about to be sent.
 * [OUTPUT]: A best-effort renewal of the immutable selection on the source.
 * [POS]: Shared by the desktop, web and native send paths. References convey no authority.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import * as Effect from "effect/Effect";
import type { BaseEndpoint } from "./baseAccess.ts";

type Draft = { threadId: ThreadId; selectionId: string; pro: BaseEndpoint };
const selections = new Map<string, { label: string; draft?: Draft }>();

export const baseSelectionLabel = (ref: string) => selections.get(ref)?.label ?? "Base";
export function rememberBaseDraft(ref: string, label: string, draft: Draft) {
  if (selections.size >= 128) selections.delete(selections.keys().next().value!);
  selections.set(ref, { label, draft });
}

export const refreshBaseDraft = Effect.fn("BaseDraft.refresh")(function (
  threadId: ThreadId,
  text: string,
) {
  if (!selections.size || !text.includes("base-selection")) return Effect.void;
  const refs = collectComposerContextReferences(text).filter(
    (ref) => ref.kind === "base-selection",
  );
  if (refs.length !== 1) return Effect.void;
  const ref = refs[0]!.contextId;
  const selection = selections.get(ref);
  const draft = selection?.draft;
  if (!draft || draft.threadId !== threadId) return Effect.void;
  // Restored drafts and offline hosts are checked again when resolving the request.
  return Effect.tryPromise({
    try: () => draft.pro.call({ op: "resolveSelection", selectionId: draft.selectionId }),
    catch: () => "offline" as const,
  }).pipe(
    Effect.tap(() =>
      Effect.sync(() => {
        if (selection.draft === draft) delete selection.draft;
      }),
    ),
    Effect.timeout("2 seconds"),
    Effect.ignore,
  );
});
