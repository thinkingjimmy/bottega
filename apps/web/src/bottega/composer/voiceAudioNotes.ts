/**
 * [INPUT]: Composer model-selection and attachment state plus the voice-model-audio-notes hidden flag.
 * [OUTPUT]: resolveComposerAudioInputSupport — classifies whether the active composer model accepts audio, does not, or is unknown.
 * [POS]: Bottega helper isolating voice-note eligibility and non-audio fallback detection from inherited ChatComposer.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isHidden } from "@t3tools/shared/bottegaFeatures";

export type ComposerAudioInputSupport = "supported" | "unsupported" | "unknown";

export function resolveComposerAudioInputSupport(input: {
  readonly hasPendingQuestion: boolean;
  readonly canAttachAudio: boolean;
  readonly hasMultipleModels: boolean;
  readonly models: ReadonlyArray<{
    readonly slug: string;
    readonly supportsAudioInput?: boolean | undefined;
  }> | null;
  readonly selectedModel: string;
}): ComposerAudioInputSupport {
  if (
    isHidden("voice-model-audio-notes") ||
    input.hasPendingQuestion ||
    !input.canAttachAudio ||
    input.hasMultipleModels ||
    input.models === null
  ) {
    return "unknown";
  }
  const matched = input.models.find((model) => model.slug === input.selectedModel);
  if (!matched) return "unknown";
  return matched.supportsAudioInput === true ? "supported" : "unsupported";
}
