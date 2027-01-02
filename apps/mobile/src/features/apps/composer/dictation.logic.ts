/**
 * [INPUT]: A voice controller, partial recognition results and a held touch.
 * [OUTPUT]: A recording-specific release action, isolated preview and cancellation intent.
 * [POS]: Isolates transient dictation updates from the saved draft and the rest of the thread.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type VoiceInputController,
  voiceInputBlocksSubmission,
} from "@t3tools/client-runtime/voice-input";

// A delayed pointer release must never finish a subsequent recording in the same draft.
export function beginHeldDictation(
  controller: VoiceInputController,
  currentTarget: () => { readonly ownerKey: string } | null,
  ownerKey: string,
  start: () => void,
) {
  if (voiceInputBlocksSubmission(controller.currentState)) return null;
  start();
  const target = currentTarget();
  const capturing = () => {
    const { phase } = controller.currentState;
    return phase === "preparing" || phase === "recording";
  };
  if (target?.ownerKey !== ownerKey || !capturing()) return null;
  return (discard: boolean) => {
    if (target !== currentTarget() || !capturing()) return;
    if (discard || controller.currentState.phase === "preparing") controller.cancel();
    else void controller.stop();
  };
}

export interface SpeechPreview {
  readonly stable: string;
  readonly pending: string;
}

// Some on-device results separate full-width punctuation from the preceding word.
export function formatSpeechText(text: string) {
  return text.replace(/[ \t]+(?=[\u3001\u3002\uFF01\uFF0C\uFF1A\uFF1B\uFF1F])/gu, "");
}

export class DictationPreview {
  private lastSample: SpeechPreview | null = null;
  private value: SpeechPreview | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = () => this.value;

  update(next: SpeechPreview | null) {
    const previous = this.lastSample;
    if (previous?.stable === next?.stable && previous?.pending === next?.pending) return;
    this.lastSample = next;
    if (next) {
      // Apple can keep the entire sentence provisional. Subdue only the newest addition.
      const continued =
        previous?.stable === next.stable && next.pending.startsWith(previous.pending);
      const prefix = continued ? previous.pending : "";
      this.value = {
        stable: formatSpeechText(next.stable + prefix),
        pending: formatSpeechText(next.pending.slice(prefix.length)),
      };
    } else {
      this.value = null;
    }
    for (const notify of this.listeners) notify();
  }
}

// Keep a small return distance so a resting thumb cannot toggle the decision.
export function shouldDiscardDictation(upwardDistance: number, discarding: boolean) {
  return upwardDistance >= (discarding ? 36 : 60);
}
