/**
 * [INPUT]: A preferred browser microphone, optional cancellation, and fallback policy.
 * [OUTPUT]: A live microphone stream with desktop audio-service recovery.
 * [POS]: Opens microphones for dictation and the local recording test.
 * [PROTOCOL]: Update this header when making changes.
 */
export async function requestMicrophone(
  microphoneId: string,
  signal?: AbortSignal,
  options?: { fallbackToDefault?: boolean },
): Promise<MediaStream> {
  const constraints = { audio: microphoneId ? { deviceId: { exact: microphoneId } } : true };
  const open = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      const name = typeof error === "object" && error !== null && "name" in error ? error.name : "";
      // bottega: The test must record from the named microphone to verify that device.
      if (
        options?.fallbackToDefault === false ||
        !microphoneId ||
        (name !== "OverconstrainedError" && name !== "NotFoundError")
      )
        throw error;
      signal?.throwIfAborted();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    if (signal?.aborted) {
      stream.getTracks().forEach((track) => track.stop());
      signal.throwIfAborted();
    }
    return stream;
  };
  try {
    return await open();
  } catch (error) {
    const desktop = window.desktopBridge;
    if (
      signal?.aborted ||
      !(error instanceof DOMException) ||
      (error.name !== "NotFoundError" && error.name !== "NotReadableError") ||
      (options?.fallbackToDefault === false && microphoneId && error.name === "NotFoundError") ||
      desktop?.getClientPlatform() !== "linux" ||
      !(await desktop.restartAudioService?.().catch(() => false))
    )
      throw error;
    signal?.throwIfAborted();
    return open();
  }
}
