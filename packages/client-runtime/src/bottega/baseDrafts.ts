/**
 * [INPUT]: A selection kept by its original client and the text about to be sent.
 * [OUTPUT]: Validation of the original thread and renewal on the source and recipient.
 * [POS]: Shared by the desktop, web and native send paths. References convey no authority.
 * [PROTOCOL]: Update this header when making changes.
 */
import { BASE_REFERENCE_LABEL, type BaseViewScope } from "@t3tools/contracts/bottega";
import { msg } from "gt-i18n";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import * as Effect from "effect/Effect";
import type { BaseEndpoint } from "./baseAccess.ts";

type Draft = { threadId: ThreadId; selectionId: string; pro: BaseEndpoint; mini: BaseEndpoint };
const selections = new Map<string, { label: string; chip: string; draft: Draft }>();

export function baseSelectionLabel(ref: string, format: "chip" | "detail" = "chip") {
  const saved = selections.get(ref);
  return (format === "detail" ? saved?.label : saved?.chip) ?? BASE_REFERENCE_LABEL;
}
export function rememberBaseDraft(ref: string, label: string, draft: Draft, chip = label) {
  if (selections.size >= 128) selections.delete(selections.keys().next().value!);
  selections.set(ref, { label, chip, draft });
}

export async function inspectBaseDraft(ref: string) {
  const draft = selections.get(ref)?.draft;
  if (!draft) return null;
  const scope = await draft.pro.call<BaseViewScope>({
    op: "resolveSelection",
    selectionId: draft.selectionId,
  });
  return { query: scope.query, count: scope.records?.length };
}

const reselect = msg("Remove the Base selection and select it again before sending.");
const single = msg("Send one Base selection at a time. Remove the extra selections to continue.");

export const refreshBaseDraft = Effect.fn("BaseDraft.refresh")(function* (
  threadId: ThreadId,
  text: string,
) {
  if (!text.includes("base-selection")) return;
  const refs = collectComposerContextReferences(text).filter(
    (ref) => ref.kind === "base-selection",
  );
  if (!refs.length) return;
  if (refs.length !== 1) return yield* Effect.fail(single);
  const ref = refs[0]!.contextId;
  const draft = selections.get(ref)?.draft;
  if (!draft || draft.threadId !== threadId) return yield* Effect.fail(reselect);
  const result = yield* Effect.tryPromise({
    try: async () => {
      await draft.pro.call({ op: "resolveSelection", selectionId: draft.selectionId });
      return draft.mini.call<{ renewed: boolean }>({
        op: "renewReference",
        threadId,
        ref,
        selectionId: draft.selectionId,
      });
    },
    catch: () => reselect,
  }).pipe(
    Effect.timeout("8 seconds"),
    Effect.mapError(() => reselect),
  );
  if (!result?.renewed) return yield* Effect.fail(reselect);
});

export function baseDraftWarning(threadId: ThreadId, text: string) {
  return Effect.runPromise(
    refreshBaseDraft(threadId, text).pipe(
      Effect.match({ onFailure: (warning) => warning, onSuccess: () => null }),
    ),
  );
}
