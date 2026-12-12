/**
 * [INPUT]: The selected browser microphone, available devices, and browser audio capture.
 * [OUTPUT]: A Settings button and a local recording test dialog with device recovery.
 * [POS]: The microphone test shown in the voice Settings row.
 * [PROTOCOL]: Update this header when making changes.
 */
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { MICROPHONE_PERMISSION_ERROR } from "@t3tools/client-runtime/voice-input";
import { MicIcon, PauseIcon, PlayIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { MicrophonePicker } from "~/bottega/speech/MicrophonePicker";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { BrowserMicrophone } from "../../speech/browserMicrophones";
import { requestMicrophone } from "../../speech/requestMicrophone";
import workletUrl from "../../speech/pcmWorklet.ts?worker&url";
import { VoiceWaveform } from "../chat/VoiceInputPill";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";

const LOOPBACK_SECONDS = 10;
const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

type Capture = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  context?: AudioContext;
  worklet?: AudioWorkletNode;
  timer?: ReturnType<typeof setTimeout>;
  elapsedTimer?: ReturnType<typeof setInterval>;
  startedAt?: number;
};

type TestError = {
  kind: "disconnected" | "retry" | "unsupported";
  message: string;
};

/**
 * Records a few seconds and plays them back in the browser. The audio never leaves this
 * device: no environment, transcriber, or provider is involved, so a silent result points
 * at the microphone rather than at transcription.
 */
export function MicrophoneTest({
  microphoneId,
  devices,
  onMicrophoneChange,
  onMicrophoneAccess,
}: {
  microphoneId: string;
  devices: readonly BrowserMicrophone[];
  onMicrophoneChange: (deviceId: string) => void;
  /** Labels and device ids become readable once the browser grants access. */
  onMicrophoneAccess: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [testDevice, setTestDevice] = useState<BrowserMicrophone | null>(null);
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "ready">("idle");
  const [recording, setRecording] = useState<{ url: string; duration: number } | null>(null);
  const [error, setError] = useState<TestError | null>(null);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const capture = useRef<Capture | null>(null);
  const recordingUrl = useRef<string | null>(null);

  const releaseCapture = useStableCallback(() => {
    const current = capture.current;
    if (!current) return;
    capture.current = null;
    clearTimeout(current.timer);
    clearInterval(current.elapsedTimer);
    current.worklet?.disconnect();
    current.worklet?.port.close();
    if (current.recorder && current.recorder.state !== "inactive") current.recorder.stop();
    current.stream?.getTracks().forEach((track) => track.stop());
    void current.context?.close().catch(() => undefined);
  });
  const discard = () => {
    if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    recordingUrl.current = null;
    setRecording(null);
    setPhase("idle");
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the microphone and the recording's object URL on unmount
  useEffect(
    () => () => {
      releaseCapture();
      if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    },
    [releaseCapture],
  );

  // bottega: Report the failed device and let the user choose another without leaving the dialog.
  const fail = (message: string, kind: TestError["kind"] = "retry") => {
    releaseCapture();
    setLevel(0);
    setPhase("idle");
    setError({ message, kind });
    if (kind === "disconnected") onMicrophoneAccess();
  };
  const start = async (deviceId: string) => {
    releaseCapture();
    discard();
    setError(null);
    setLevel(0);
    setElapsed(0);
    setPhase("starting");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined" ||
      typeof AudioWorkletNode === "undefined"
    ) {
      fail(
        gt`Microphone testing is unavailable in this browser. Use HTTPS or the desktop app.`,
        "unsupported",
      );
      return;
    }
    const current: Capture = {};
    capture.current = current;
    try {
      const stream = await requestMicrophone(deviceId, undefined, { fallbackToDefault: false });
      if (capture.current !== current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      current.stream = stream;
      onMicrophoneAccess();
      const recorder = new MediaRecorder(stream);
      current.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.addEventListener("dataavailable", ({ data }) => {
        if (capture.current === current && data.size) chunks.push(data);
      });
      recorder.addEventListener("stop", () => {
        if (capture.current !== current) return;
        const blob = new Blob(chunks, { type: recorder.mimeType });
        const duration =
          current.startedAt === undefined ? 0 : (performance.now() - current.startedAt) / 1_000;
        releaseCapture();
        setLevel(0);
        if (!blob.size) {
          fail(gt`No audio was recorded. Try again.`);
          return;
        }
        recordingUrl.current = URL.createObjectURL(blob);
        setRecording({ url: recordingUrl.current, duration });
        setPhase("ready");
      });
      const onRecordingError = () => {
        if (capture.current !== current) return;
        fail(gt`Could not record microphone audio. Try again.`);
      };
      recorder.addEventListener("error", onRecordingError);
      for (const track of stream.getAudioTracks()) {
        track.addEventListener(
          "ended",
          () => {
            if (capture.current !== current) return;
            fail(
              gt`The microphone disconnected. Choose another microphone and try again.`,
              "disconnected",
            );
          },
          { once: true },
        );
      }
      const context = new AudioContext();
      current.context = context;
      await context.audioWorklet.addModule(workletUrl);
      if (capture.current !== current) return;
      const worklet = new AudioWorkletNode(context, "t3-pcm-capture", {
        channelCount: 1,
        processorOptions: { meterOnly: true },
      });
      current.worklet = worklet;
      worklet.port.onmessage = ({ data }: MessageEvent<number | "stopped">) => {
        if (capture.current === current && typeof data === "number") setLevel(data);
      };
      worklet.onprocessorerror = onRecordingError;
      context.createMediaStreamSource(stream).connect(worklet);
      worklet.connect(context.destination);
      await context.resume();
      if (capture.current !== current) return;
      const startedAt = performance.now();
      current.startedAt = startedAt;
      current.elapsedTimer = setInterval(() => {
        setElapsed(Math.min(LOOPBACK_SECONDS, Math.floor((performance.now() - startedAt) / 1_000)));
      }, 100);
      recorder.start();
      worklet.port.postMessage("start", []);
      setPhase("recording");
      current.timer = setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
      }, LOOPBACK_SECONDS * 1_000);
    } catch (cause) {
      if (capture.current !== current) return;
      const name = typeof cause === "object" && cause !== null && "name" in cause && cause.name;
      if (name === "NotFoundError" || name === "OverconstrainedError") {
        fail(
          deviceId
            ? gt`The microphone disconnected. Choose another microphone and try again.`
            : gt`No microphone found.`,
          "disconnected",
        );
        return;
      }
      fail(
        name === "NotAllowedError"
          ? messages(MICROPHONE_PERMISSION_ERROR)
          : cause instanceof Error
            ? (errorDisplayMessage(cause, m) ?? cause.message)
            : gt`Could not access the microphone.`,
      );
    }
  };
  const device = (deviceId: string) =>
    devices.find((input) => input.deviceId === deviceId) ?? {
      deviceId,
      label: deviceId ? gt`Selected microphone (Unavailable)` : gt`System default`,
    };
  const changeOpen = (open: boolean) => {
    if (open) {
      setTestDevice(device(microphoneId));
      void start(microphoneId);
    } else {
      releaseCapture();
      discard();
      setTestDevice(null);
      setError(null);
    }
  };
  const activeDevice = testDevice ?? device(microphoneId);
  const ready = phase === "ready" && recording;

  const control =
    phase === "recording" ? (
      <Button
        size="sm"
        aria-label={gt`Stop recording`}
        onClick={() => {
          const recorder = capture.current?.recorder;
          if (recorder && recorder.state !== "inactive") recorder.stop();
        }}
      >
        <SquareIcon />
        <T>Stop</T>
      </Button>
    ) : error?.kind === "disconnected" ? (
      <MicrophonePicker
        value={null}
        label={gt`Choose microphone`}
        className="max-w-full sm:w-56"
        devices={devices.filter(({ deviceId }) => deviceId !== activeDevice.deviceId)}
        onChange={(deviceId) => {
          onMicrophoneChange(deviceId);
          setTestDevice(device(deviceId));
          setError(null);
        }}
      />
    ) : phase === "starting" || error?.kind === "unsupported" ? (
      <DialogClose render={<Button size="sm" variant="outline" />}>
        {error?.kind === "unsupported"
          ? gt({ context: "button, closes the dialog" })`Close`
          : gt`Cancel`}
      </DialogClose>
    ) : (
      <>
        {ready ? (
          <DialogClose render={<Button size="sm" variant="ghost-muted" />}>
            <T>Discard recording</T>
          </DialogClose>
        ) : null}
        <Button size="sm" onClick={() => void start(activeDevice.deviceId)}>
          <RotateCcwIcon />
          {ready ? gt`Record again` : gt`Test again`}
        </Button>
      </>
    );
  const panel = error ? (
    <p role="alert" className="text-sm text-destructive">
      {error.message}
    </p>
  ) : phase === "starting" ? (
    <p role="status" className="text-sm text-muted-foreground">
      <T>Opening microphone…</T>
    </p>
  ) : phase === "recording" || ready ? (
    <div className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2 py-1">
      {ready ? (
        <MicrophonePlayback key={ready.url} src={ready.url} duration={ready.duration} />
      ) : (
        <>
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
          <div className="flex min-w-0 flex-1">
            <VoiceWaveform level={level} />
          </div>
          <span
            className="ms-auto shrink-0 text-xs tabular-nums text-muted-foreground"
            aria-label={gt`Recording time`}
          >
            {formatTime(elapsed)} / {formatTime(LOOPBACK_SECONDS)}
          </span>
          <meter
            aria-label={gt`Microphone input level`}
            min={0}
            max={1}
            value={level}
            className="sr-only"
          />
        </>
      )}
    </div>
  ) : (
    <p className="text-sm text-muted-foreground">
      <T>Record ten seconds and play it back. The audio stays on this device.</T>
    </p>
  );

  return (
    <Dialog onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
        <MicIcon />
        <T>Test microphone</T>
      </DialogTrigger>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="me-8">
            <T>Test microphone</T>
          </DialogTitle>
          <DialogDescription>
            {devices.find(({ deviceId }) => deviceId === activeDevice.deviceId)?.label ??
              activeDevice.label}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>{panel}</DialogPanel>
        <DialogFooter>{control}</DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function MicrophonePlayback({ src, duration }: { src: string; duration: number }) {
  const gt = useGT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [failed, setFailed] = useState(false);
  const progress = duration > 0 ? Math.min(position / duration, 1) * 100 : 0;

  const togglePlayback = async () => {
    const player = audio.current;
    if (!player) return;
    if (!player.paused) {
      player.pause();
      return;
    }
    setFailed(false);
    if (player.ended) player.currentTime = 0;
    try {
      await player.play();
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={() => setPosition(audio.current?.currentTime ?? 0)}
        onError={() => setFailed(true)}
      />
      <Button
        size="icon-sm-pill"
        variant="outline"
        aria-label={playing ? gt`Pause recording` : gt`Play recording`}
        onClick={() => void togglePlayback()}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </Button>
      {failed ? (
        <p role="alert" className="min-w-0 flex-1 text-xs text-destructive">
          <T>Could not play this recording. Try recording again.</T>
        </p>
      ) : (
        <input
          type="range"
          aria-label={gt`Recording playback position`}
          min={0}
          max={duration}
          step={0.01}
          value={Math.min(position, duration)}
          style={{
            background: `linear-gradient(to right, var(--primary) ${progress}%, var(--muted) ${progress}%)`,
          }}
          disabled={duration <= 0}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (audio.current) audio.current.currentTime = next;
            setPosition(next);
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-muted accent-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-thumb]:size-2.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary forced-colors:appearance-auto forced-colors:[&::-webkit-slider-thumb]:appearance-auto"
        />
      )}
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {formatTime(position)} / {formatTime(duration)}
      </span>
    </>
  );
}
