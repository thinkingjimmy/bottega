/**
 * [INPUT]: The selected audio route and an on-device speech locale.
 * [OUTPUT]: Meter samples, revisable text and a complete local recording for fallback.
 * [POS]: The iOS recorder for mobile dictation. The existing audio session owns routing.
 * [PROTOCOL]: Update this header when making changes.
 */

import Accelerate
import AVFoundation
import ExpoModulesCore
import Speech

final class BottegaSpeechInput {
  private let lock = NSLock()
  private weak var recorder: BottegaSpeechRecorder?

  func recorderDefinition() -> ClassDefinition {
    Class(BottegaSpeechRecorder.self) {
      Constructor { () -> BottegaSpeechRecorder in
        let recorder = BottegaSpeechRecorder()
        self.lock.withLock { self.recorder = recorder }
        return recorder
      }
      Property("uri") { (recorder: BottegaSpeechRecorder) in recorder.capture?.url.absoluteString }
      AsyncFunction("prepareToRecordAsync") { (recorder: BottegaSpeechRecorder) in
        recorder.prepare()
      }
      Function("record") { (recorder: BottegaSpeechRecorder) in try recorder.record() }
      AsyncFunction("stop") { (recorder: BottegaSpeechRecorder) in try recorder.stop() }
      Function("getStatus") { (recorder: BottegaSpeechRecorder) in recorder.status() }
      Function("getAvailableInputs") { (_: BottegaSpeechRecorder) in
        AVAudioSession.sharedInstance().availableInputs?.map {
          ["name": $0.portName, "uid": $0.uid, "type": $0.portType.rawValue]
        } ?? []
      }
      Function("setInput") { (_: BottegaSpeechRecorder, uid: String) in
        let session = AVAudioSession.sharedInstance()
        if let input = session.availableInputs?.first(where: { $0.uid == uid }) {
          try session.setPreferredInput(input)
        }
      }
    }
  }

  private func matching(_ uri: String) -> SpeechCapture? {
    let capture = lock.withLock { recorder?.capture }
    return capture?.url.absoluteString == uri ? capture : nil
  }

  func transcribe(uri: String, locale: String) async -> String? {
    guard #available(iOS 26, *), let capture = matching(uri) else { return nil }
    return await capture.transcribe(locale: locale)
  }

  func cancel(uri: String) {
    matching(uri)?.cancel()
  }
}

private final class BottegaSpeechRecorder: SharedObject {
  private let lock = NSLock()
  private var current: SpeechCapture?
  var capture: SpeechCapture? { lock.withLock { current } }
  private var engine: AVAudioEngine?
  private var observers: [NSObjectProtocol] = []

  func prepare() {
    try? stop()
    lock.withLock { current = SpeechCapture() }
  }

  func record() throws {
    guard let capture, engine == nil else { throw CocoaError(.fileWriteUnknown) }
    let engine = AVAudioEngine()
    let node = engine.inputNode
    let format = node.outputFormat(forBus: 0)
    guard format.channelCount > 0, format.sampleRate > 0 else { throw CocoaError(.featureUnsupported) }
    try capture.open(format)
    node.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
      do {
        try capture.append(buffer)
      } catch {
        self?.reportInterruption(capture)
      }
    }
    self.engine = engine
    do {
      try engine.start()
    } catch {
      try? stop()
      throw error
    }
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
        self?.interrupt(capture)
      },
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] event in
        if event.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue {
          self?.interrupt(capture)
        }
      },
    ]
  }

  private func interrupt(_ capture: SpeechCapture) {
    guard capture.interrupt() else { return }
    reportInterruption(capture)
  }

  private func reportInterruption(_ capture: SpeechCapture) {
    emit(event: "recordingStatusUpdate", payload: [
      "id": capture.url.lastPathComponent, "url": capture.url.absoluteString,
      "isFinished": true, "hasError": true, "error": NSNull(),
    ] as [String: Any])
  }

  func status() -> [String: Any] { capture?.status() ?? ["isRecording": false] }

  func stop() throws {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers.removeAll()
    engine?.inputNode.removeTap(onBus: 0)
    engine?.stop()
    engine = nil
    try capture?.finish()
  }

  override func sharedObjectWillRelease() {
    capture?.cancel()
    try? stop()
    super.sharedObjectWillRelease()
  }
}

private final class SpeechCapture: @unchecked Sendable {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".caf")
  private let lock = NSLock()
  private var file: AVAudioFile?
  private var failed = false
  private var duration = 0.0
  private var level: Float = -160
  private var preview: [String: String]?
  // Model installation can outlast a recording. Bound the queue and use the file if it overflows.
  private let audio = AsyncThrowingStream<AVAudioPCMBuffer, Error>.makeStream(
    bufferingPolicy: .bufferingOldest(64))
  private var recognition: Task<String?, Never>?
  private var cancelled = false

  func open(_ format: AVAudioFormat) throws {
    let output = try AVAudioFile(forWriting: url, settings: format.settings)
    lock.withLock { file = output }
  }

  func append(_ buffer: AVAudioPCMBuffer) throws {
    guard buffer.frameLength > 0 else { return }
    try lock.withLock {
      guard let file, !failed else { return }
      do {
        try file.write(from: buffer)
      } catch {
        // Publish the failure before releasing the lock to a concurrent stop.
        failed = true
        throw error
      }
      duration += Double(buffer.frameLength) / buffer.format.sampleRate
      if let channel = buffer.floatChannelData?[0] {
        var rms: Float = 0
        vDSP_rmsqv(channel, 1, &rms, vDSP_Length(buffer.frameLength))
        level = 20 * log10(max(0.00000001, rms))
      }
      if case .dropped = audio.continuation.yield(buffer) {
        audio.continuation.finish(throwing: CocoaError(.fileReadTooLarge))
      }
    }
  }

  func status() -> [String: Any] {
    lock.withLock {
      var status: [String: Any] = [
        "durationMillis": Int(duration * 1000), "metering": level, "isRecording": file != nil,
        "url": url.absoluteString, "mediaServicesDidReset": false,
      ]
      status["preview"] = preview
      return status
    }
  }

  func interrupt() -> Bool {
    lock.withLock {
      guard !failed, file != nil else { return false }
      failed = true
      return true
    }
  }

  func finish() throws {
    try lock.withLock {
      file?.close()
      file = nil
      // Stop can race the interruption event after the controller starts transcribing.
      if failed {
        let error = CocoaError(.fileWriteUnknown)
        audio.continuation.finish(throwing: error)
        throw error
      }
      audio.continuation.finish()
    }
  }

  func cancel() {
    let task = lock.withLock {
      cancelled = true
      preview = nil
      return recognition
    }
    task?.cancel()
    audio.continuation.finish(throwing: CancellationError())
  }

  @available(iOS 26, *)
  func transcribe(locale: String) async -> String? {
    let task = lock.withLock { () -> Task<String?, Never>? in
      guard !cancelled, recognition == nil else { return nil }
      let task = Task { try? await self.analyze(locale: locale) }
      recognition = task
      return task
    }
    defer {
      lock.withLock {
        recognition = nil
        preview = nil
      }
    }
    return await task?.value
  }

  @available(iOS 26, *)
  private func analyze(locale: String) async throws -> String? {
    let speech = SpeechTranscriber(locale: Locale(identifier: locale), preset: .progressiveTranscription)
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [speech]) else {
      return nil
    }
    let analyzer = SpeechAnalyzer(modules: [speech])
    let converter = SpeechBufferConverter(format)
    let inputs = audio.stream.compactMap { try converter.convert($0) }
    let results = Task { () throws -> String in
      var stable = ""
      for try await result in speech.results {
        let text = String(result.text.characters)
        if result.isFinal { stable += text }
        self.lock.withLock {
          self.preview = ["stable": stable, "pending": result.isFinal ? "" : text]
        }
      }
      return stable.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    do {
      try Task.checkCancellation()
      guard let end = try await analyzer.analyzeSequence(inputs) else {
        throw CocoaError(.fileReadCorruptFile)
      }
      try await analyzer.finalizeAndFinish(through: end)
      let text = try await results.value
      return text.isEmpty ? nil : text
    } catch {
      results.cancel()
      await analyzer.cancelAndFinishNow()
      _ = try? await results.value
      throw error
    }
  }
}

// Only the analyzer consumes this sequence. Keep resampling state across microphone buffers.
@available(iOS 26, *)
private final class SpeechBufferConverter: @unchecked Sendable {
  private let format: AVAudioFormat
  private var converter: AVAudioConverter?

  init(_ format: AVAudioFormat) { self.format = format }

  func convert(_ input: AVAudioPCMBuffer) throws -> AnalyzerInput? {
    if input.format == format { return AnalyzerInput(buffer: input) }
    if converter == nil { converter = AVAudioConverter(from: input.format, to: format) }
    let frames = ceil(Double(input.frameLength) * format.sampleRate / input.format.sampleRate)
    guard let converter,
      let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames) + 1)
    else { throw CocoaError(.fileReadUnsupportedScheme) }
    var consumed = false
    var error: NSError?
    converter.convert(to: output, error: &error) { _, status in
      status.pointee = consumed ? .noDataNow : .haveData
      defer { consumed = true }
      return consumed ? nil : input
    }
    if let error { throw error }
    return output.frameLength > 0 ? AnalyzerInput(buffer: output) : nil
  }
}
