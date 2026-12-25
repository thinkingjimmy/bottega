/**
 * [INPUT]: A stashed prompt entry whose image encoder did not finish or that carries legacy flags.
 * [OUTPUT]: A recoverable prompt entry with orphaned image chips and legacy flags cleared.
 * [POS]: Normalizes interrupted prompt stash entries for Bottega's local/host stash store.
 * [PROTOCOL]: Update this header when making changes.
 */
import { removeInlineContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import type { PromptStashEntry } from "~/promptStashStore";

export function recoverStashImages(entry: PromptStashEntry): PromptStashEntry {
  if (!entry.pendingImageCount) {
    return entry.preparing ? { ...entry, pendingQueueMove: true, preparing: false } : entry;
  }
  let prompt = entry.prompt;
  for (const { kind, contextId } of collectComposerContextReferences(entry.prompt)) {
    if (kind === "image") prompt = removeInlineContextReference(prompt, contextId).prompt;
  }
  return {
    ...entry,
    prompt,
    pendingImageCount: 0,
    preparing: false,
    unreadableImageNames: [
      ...(entry.unreadableImageNames ?? []),
      ...Array.from(
        { length: entry.pendingImageCount },
        (_, index) => `image ${index + 1} (not saved before reload)`,
      ),
    ],
  };
}
