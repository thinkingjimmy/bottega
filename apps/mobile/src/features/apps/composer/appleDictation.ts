/**
 * [INPUT]: The native speech bridge, recording URI and prepared on-device language.
 * [OUTPUT]: Final live text, or null to transcribe the complete audio file.
 * [POS]: Links cancellation of a mobile dictation to the matching Apple Speech capture.
 * [PROTOCOL]: Update this header when making changes.
 */

import { throwIfVoiceTranscriptionAborted } from "@t3tools/client-runtime/voice-input";
import type { RecorderState, RecordingStatus } from "expo-audio";
import type { NativeVoiceRecorder } from "../../voice-input/lazyVoiceRecorder";
import { formatSpeechText } from "./dictation.logic";

export interface LiveAppleSpeech {
  readonly BottegaSpeechRecorder?: new () => NativeVoiceRecorder<RecordingStatus, RecorderState>;
  startLive?: (uri: string, locale: string) => Promise<string | null>;
  cancelLive?: (uri: string) => void;
}

export async function transcribeLiveSpeech(
  native: LiveAppleSpeech,
  uri: string,
  language: string,
  signal: AbortSignal,
) {
  throwIfVoiceTranscriptionAborted(signal);
  if (!native.startLive) return null;
  const cancel = () => native.cancelLive?.(uri);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const text = await native.startLive(uri, language).catch(() => null);
    throwIfVoiceTranscriptionAborted(signal);
    return text === null ? null : formatSpeechText(text);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
