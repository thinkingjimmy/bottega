import { AudioModule } from "expo-audio";
// bottega: Android supplies its own recorder in voiceRecorder.android.ts.
import { createAppleVoiceRecorder } from "./voiceTranscription.ios";

export function createVoiceRecorder(
  options: ConstructorParameters<typeof AudioModule.AudioRecorder>[0],
) {
  // bottega: Record once for both the live preview and the file fallback.
  return createAppleVoiceRecorder() ?? new AudioModule.AudioRecorder(options);
}
