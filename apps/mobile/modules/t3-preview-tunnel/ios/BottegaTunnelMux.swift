// [INPUT]: Ticketed preview tunnel URLs and local SOCKS5 TCP streams per environment.
// [OUTPUT]: Single persistent multiplexed WebSocket client (`/api/preview/tunnel/mux`) with raw-deflate decompression, bidirectional per-stream flow control, verified Open Artifact service flags, keepalive/foreground liveness probes, bounded connect/open timeouts, stale-connection classification, and legacy fallback detection.
// [POS]: Replaces per-TCP-connection TLS+WebSocket handshakes with one warm multiplexed socket per environment on iOS.
// [PROTOCOL]: Update this header when making changes.

import Compression
import Foundation

private let muxFrameOpen: UInt8 = 0x01
private let muxFrameOpenOk: UInt8 = 0x02
private let muxFrameOpenErr: UInt8 = 0x03
private let muxFrameData: UInt8 = 0x04
private let muxFrameEof: UInt8 = 0x05
private let muxFrameReset: UInt8 = 0x06
private let muxFrameWindow: UInt8 = 0x07
private let muxFramePing: UInt8 = 0x08
private let muxFramePong: UInt8 = 0x09
private let muxFrameDataDeflated: UInt8 = 0x0a

private let muxOpenFlagArtifactService: UInt8 = 0x01

private let muxErrPortRefused: UInt8 = 1
private let muxErrDisabled: UInt8 = 2

private let muxInitialWindowBytes = 512 * 1024
private let muxMaxWindowBytes = 16 * 1024 * 1024
private let muxMaxSendChunkBytes = 32 * 1024
private let muxMaxDeflateRawBytes = 128 * 1024
private let muxWindowRefillThreshold = 128 * 1024
private let muxDefaultConnectTimeoutSeconds: TimeInterval = 15
private let muxDefaultOpenTimeoutSeconds: TimeInterval = 10
private let muxDefaultPingIntervalSeconds: TimeInterval = 30
private let muxDefaultPingTimeoutSeconds: TimeInterval = 4

enum BottegaMuxOpenFailure {
  case unsupported
  case portRefused
  case environment
  case staleConnection
  case outdated
}

final class BottegaMuxStreamHandle: @unchecked Sendable {
  fileprivate let streamId: UInt32
  private weak var client: BottegaTunnelMuxClient?
  private let lock = NSLock()
  private var deliveredSinceRefill = 0
  private var closed = false

  fileprivate init(streamId: UInt32, client: BottegaTunnelMuxClient) {
    self.streamId = streamId
    self.client = client
  }

  func send(_ data: Data, completion: @escaping (Error?) -> Void) {
    let isClosed = lock.withLock { closed }
    guard let client, !isClosed else { return completion(URLError(.cancelled)) }
    client.sendData(streamId: streamId, data: data, completion: completion)
  }

  func sendEof() {
    let isClosed = lock.withLock { closed }
    guard let client, !isClosed else { return }
    client.sendStreamEof(streamId: streamId)
  }

  func acknowledgeDelivered(_ byteCount: Int) {
    guard byteCount > 0 else { return }
    let delta: Int? = lock.withLock {
      guard !closed else { return nil }
      deliveredSinceRefill += byteCount
      guard deliveredSinceRefill >= muxWindowRefillThreshold else { return nil }
      let refill = deliveredSinceRefill
      deliveredSinceRefill = 0
      return refill
    }
    if let delta, let client {
      client.sendWindow(streamId: streamId, delta: UInt32(delta))
    }
  }

  func close() {
    let shouldClose = lock.withLock { () -> Bool in
      guard !closed else { return false }
      closed = true
      return true
    }
    guard shouldClose else { return }
    client?.closeStream(streamId: streamId, sendReset: true)
  }
}

/// Manages one persistent `/api/preview/tunnel/mux` WebSocket for an environment.
final class BottegaTunnelMuxClient: @unchecked Sendable {
  struct StreamCallbacks {
    let onOpen: (BottegaMuxStreamHandle, Bool) -> Void
    let onData: (Data) -> Void
    let onEof: () -> Void
    let onReset: () -> Void
    let onOpenError: (BottegaMuxOpenFailure) -> Void
  }

  private struct PendingOpen {
    let port: UInt16
    let callbacks: StreamCallbacks
  }

  private struct PendingSend {
    let data: Data
    var offset: Int
    let completion: (Error?) -> Void
  }

  private final class ActiveStream {
    let onReusedConnection: Bool
    let handle: BottegaMuxStreamHandle
    let callbacks: StreamCallbacks
    var opened = false
    var sendWindow = muxInitialWindowBytes
    var pendingSend: PendingSend?
    var sendInFlight = false
    var pendingEof = false
    var openTimeoutWork: DispatchWorkItem?

    init(
      onReusedConnection: Bool,
      handle: BottegaMuxStreamHandle,
      callbacks: StreamCallbacks
    ) {
      self.onReusedConnection = onReusedConnection
      self.handle = handle
      self.callbacks = callbacks
    }

    func cancelOpenTimeout() {
      openTimeoutWork?.cancel()
      openTimeoutWork = nil
    }

    func failPendingSend(_ error: Error) {
      if let pending = pendingSend {
        pendingSend = nil
        pending.completion(error)
      }
    }
  }

  private let queue = DispatchQueue(label: "com.bottega.preview-tunnel-mux")
  private let connectTimeout: TimeInterval
  private let openTimeout: TimeInterval
  private let pingInterval: TimeInterval
  private let pingTimeout: TimeInterval
  private var task: URLSessionWebSocketTask?
  private var connectionGeneration: UInt64 = 0
  private var connecting = false
  private var connected = false
  private var activeBaseKey: String?
  private var unsupportedBaseKey: String?
  private var lastReceivedAt: TimeInterval = 0
  private var connectTimeoutWork: DispatchWorkItem?
  private var pingWork: DispatchWorkItem?
  private var pingTimeoutWork: DispatchWorkItem?
  private var pendingReconnectTarget: (baseUrl: String, baseKey: String)?
  private var nextStreamId: UInt32 = 1
  private var pendingOpens: [PendingOpen] = []
  private var streams: [UInt32: ActiveStream] = [:]

  init(
    connectTimeout: TimeInterval = muxDefaultConnectTimeoutSeconds,
    openTimeout: TimeInterval = muxDefaultOpenTimeoutSeconds,
    pingInterval: TimeInterval = muxDefaultPingIntervalSeconds,
    pingTimeout: TimeInterval = muxDefaultPingTimeoutSeconds
  ) {
    self.connectTimeout = connectTimeout
    self.openTimeout = openTimeout
    self.pingInterval = pingInterval
    self.pingTimeout = pingTimeout
  }

  deinit {
    connectTimeoutWork?.cancel()
    pingWork?.cancel()
    pingTimeoutWork?.cancel()
  }

  /// Pre-opens the persistent mux WebSocket proactively before the first SOCKS5 socket arrives,
  /// or probes an idle existing socket so dead cellular/proxy connections are replaced early.
  func prewarm(baseUrl: String) {
    queue.async { [self] in
      let key = Self.baseOriginKey(baseUrl)
      if unsupportedBaseKey == key { return }
      if connected && activeBaseKey == key {
        if pingInterval > 0, ProcessInfo.processInfo.systemUptime - lastReceivedAt >= pingInterval {
          sendLivenessPing(
            generation: connectionGeneration,
            reconnectBaseUrl: baseUrl,
            reconnectBaseKey: key
          )
        }
        return
      }
      if connecting && activeBaseKey == key { return }
      if activeBaseKey != nil && activeBaseKey != key {
        teardownConnection(failure: .environment, allowProactiveReconnect: false)
      }
      connectMux(baseUrl: baseUrl, baseKey: key)
    }
  }

  /// Probes any existing mux WebSocket on foreground resume and proactively reconnects if dead.
  func handleForeground(baseUrl: String?) {
    queue.async { [self] in
      let key = baseUrl.map(Self.baseOriginKey)
      if connected, task != nil {
        if let key, activeBaseKey != key {
          teardownConnection(failure: .environment, allowProactiveReconnect: false)
          if let baseUrl, unsupportedBaseKey != key {
            connectMux(baseUrl: baseUrl, baseKey: key)
          }
          return
        }
        sendLivenessPing(
          generation: connectionGeneration,
          reconnectBaseUrl: baseUrl,
          reconnectBaseKey: key
        )
        return
      }
      if !connecting, let baseUrl, let key, unsupportedBaseKey != key {
        connectMux(baseUrl: baseUrl, baseKey: key)
      }
    }
  }

  /// Opens a multiplexed TCP stream to `port` over the persistent mux WebSocket.
  func openStream(port: UInt16, baseUrl: String, callbacks: StreamCallbacks) {
    queue.async { [self] in
      let key = Self.baseOriginKey(baseUrl)
      if unsupportedBaseKey == key {
        callbacks.onOpenError(.unsupported)
        return
      }
      if activeBaseKey != nil && activeBaseKey != key {
        teardownConnection(failure: .environment, allowProactiveReconnect: false)
      }
      if connected, task != nil {
        sendOpen(port: port, callbacks: callbacks, onReusedConnection: true)
        return
      }
      pendingOpens.append(PendingOpen(port: port, callbacks: callbacks))
      if !connecting {
        connectMux(baseUrl: baseUrl, baseKey: key)
      }
    }
  }

  func stop() {
    queue.async { [self] in
      teardownConnection(failure: .environment, allowProactiveReconnect: false)
    }
  }

  fileprivate func sendData(streamId: UInt32, data: Data, completion: @escaping (Error?) -> Void) {
    queue.async { [self] in
      guard connected, task != nil, let stream = streams[streamId] else {
        return completion(URLError(.networkConnectionLost))
      }
      guard !data.isEmpty else {
        return completion(nil)
      }
      stream.pendingSend = PendingSend(data: data, offset: 0, completion: completion)
      flushPendingSend(streamId: streamId, stream: stream)
    }
  }

  fileprivate func sendStreamEof(streamId: UInt32) {
    queue.async { [self] in
      guard connected, let task, let stream = streams[streamId] else { return }
      if stream.pendingSend != nil || stream.sendInFlight {
        stream.pendingEof = true
        return
      }
      let frame = Self.encodeFrame(type: muxFrameEof, streamId: streamId, payload: Data())
      task.send(.data(frame)) { _ in }
    }
  }

  fileprivate func sendControl(type: UInt8, streamId: UInt32, payload: Data = Data()) {
    queue.async { [self] in
      guard connected, let task else { return }
      let frame = Self.encodeFrame(type: type, streamId: streamId, payload: payload)
      task.send(.data(frame)) { _ in }
    }
  }

  fileprivate func sendWindow(streamId: UInt32, delta: UInt32) {
    var payload = Data(count: 4)
    payload[0] = UInt8((delta >> 24) & 0xff)
    payload[1] = UInt8((delta >> 16) & 0xff)
    payload[2] = UInt8((delta >> 8) & 0xff)
    payload[3] = UInt8(delta & 0xff)
    sendControl(type: muxFrameWindow, streamId: streamId, payload: payload)
  }

  fileprivate func closeStream(streamId: UInt32, sendReset: Bool) {
    queue.async { [self] in
      guard let stream = streams.removeValue(forKey: streamId) else { return }
      stream.cancelOpenTimeout()
      stream.failPendingSend(URLError(.cancelled))
      if sendReset, connected, let task {
        let frame = Self.encodeFrame(type: muxFrameReset, streamId: streamId, payload: Data())
        task.send(.data(frame)) { _ in }
      }
    }
  }

  private func flushPendingSend(streamId: UInt32, stream: ActiveStream) {
    guard connected, let task, streams[streamId] === stream else { return }
    guard !stream.sendInFlight else { return }
    guard var pending = stream.pendingSend else {
      if stream.pendingEof {
        stream.pendingEof = false
        let frame = Self.encodeFrame(type: muxFrameEof, streamId: streamId, payload: Data())
        task.send(.data(frame)) { _ in }
      }
      return
    }
    guard stream.sendWindow > 0 else { return }

    let remaining = pending.data.count - pending.offset
    let sliceLen = min(remaining, stream.sendWindow, muxMaxSendChunkBytes)
    let start = pending.data.index(pending.data.startIndex, offsetBy: pending.offset)
    let end = pending.data.index(start, offsetBy: sliceLen)
    let slice = Data(pending.data[start..<end])

    stream.sendWindow -= sliceLen
    pending.offset += sliceLen
    let finished = pending.offset >= pending.data.count
    let completion = finished ? pending.completion : nil
    stream.pendingSend = finished ? nil : pending
    stream.sendInFlight = true

    let generation = connectionGeneration
    let frame = Self.encodeFrame(type: muxFrameData, streamId: streamId, payload: slice)
    task.send(.data(frame)) { [weak self] error in
      self?.queue.async {
        guard let self else {
          completion?(error ?? URLError(.cancelled))
          return
        }
        stream.sendInFlight = false
        if let error {
          completion?(error)
          stream.failPendingSend(error)
          if self.connectionGeneration == generation {
            self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
          }
          return
        }
        completion?(nil)
        if self.connectionGeneration == generation, self.streams[streamId] === stream {
          self.flushPendingSend(streamId: streamId, stream: stream)
        }
      }
    }
  }

  private func connectMux(baseUrl: String, baseKey: String) {
    guard let muxUrl = Self.muxEndpointUrl(from: baseUrl) else {
      failPending(with: .unsupported)
      return
    }
    connectTimeoutWork?.cancel()
    connectTimeoutWork = nil
    if let old = task {
      BottegaTunnelWebSocketSession.shared.close(old)
      task = nil
    }
    connectionGeneration &+= 1
    let generation = connectionGeneration
    connecting = true
    connected = false
    activeBaseKey = baseKey
    if connectTimeout > 0 {
      let timeoutWork = DispatchWorkItem { [weak self] in
        guard let self, self.connectionGeneration == generation, self.connecting else { return }
        T3TunnelDiagnostics.shared.note { $0.tunnelError = "mux handshake timed out" }
        self.teardownConnection(failure: .environment, allowProactiveReconnect: false)
      }
      connectTimeoutWork = timeoutWork
      queue.asyncAfter(deadline: .now() + connectTimeout, execute: timeoutWork)
    }
    let ws = BottegaTunnelWebSocketSession.shared.open(
      url: muxUrl,
      timeoutInterval: max(connectTimeout, 1)
    ) { [weak self] error in
      self?.queue.async {
        guard let self, self.connectionGeneration == generation, let currentTask = self.task else {
          return
        }
        self.connectTimeoutWork?.cancel()
        self.connectTimeoutWork = nil
        if let error {
          T3TunnelDiagnostics.shared.note { $0.tunnelError = error.localizedDescription }
          let status = (currentTask.response as? HTTPURLResponse)?.statusCode
          let isDisabled =
            (currentTask.response as? HTTPURLResponse)?.value(
              forHTTPHeaderField: "x-t3-tunnel-disabled"
            ) != nil
          let failure: BottegaMuxOpenFailure
          if !isDisabled, let status, (200..<300).contains(status) || status == 404 {
            self.unsupportedBaseKey = baseKey
            failure = .unsupported
          } else {
            failure = .environment
          }
          self.teardownConnection(failure: failure, allowProactiveReconnect: false)
          return
        }
        self.connecting = false
        self.connected = true
        self.lastReceivedAt = ProcessInfo.processInfo.systemUptime
        self.scheduleKeepalive(generation: generation, delay: self.pingInterval)
        let queued = self.pendingOpens
        self.pendingOpens = []
        for item in queued {
          self.sendOpen(port: item.port, callbacks: item.callbacks, onReusedConnection: false)
        }
        self.receiveLoop(currentTask, generation: generation)
      }
    }
    task = ws
  }

  private func scheduleKeepalive(generation: UInt64, delay: TimeInterval) {
    pingWork?.cancel()
    pingWork = nil
    guard pingInterval > 0 else { return }
    let work = DispatchWorkItem { [weak self] in
      guard let self, self.connectionGeneration == generation, self.connected else { return }
      let elapsed = ProcessInfo.processInfo.systemUptime - self.lastReceivedAt
      if elapsed + 0.05 >= self.pingInterval {
        self.sendLivenessPing(generation: generation, reconnectBaseUrl: nil, reconnectBaseKey: nil)
        self.scheduleKeepalive(generation: generation, delay: self.pingInterval)
      } else {
        self.scheduleKeepalive(generation: generation, delay: max(0.05, self.pingInterval - elapsed))
      }
    }
    pingWork = work
    queue.asyncAfter(deadline: .now() + max(0.05, delay), execute: work)
  }

  private func sendLivenessPing(
    generation: UInt64,
    reconnectBaseUrl: String?,
    reconnectBaseKey: String?
  ) {
    guard connected, let task, connectionGeneration == generation else { return }
    if let reconnectBaseUrl, let reconnectBaseKey {
      pendingReconnectTarget = (reconnectBaseUrl, reconnectBaseKey)
    }
    guard pingTimeoutWork == nil else { return }
    if pingTimeout > 0 {
      let work = DispatchWorkItem { [weak self] in
        guard let self, self.connectionGeneration == generation, self.connected else { return }
        T3TunnelDiagnostics.shared.note { $0.tunnelError = "mux ping timed out" }
        self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
      }
      pingTimeoutWork = work
      queue.asyncAfter(deadline: .now() + pingTimeout, execute: work)
    }
    let frame = Self.encodeFrame(type: muxFramePing, streamId: 0, payload: Data())
    task.send(.data(frame)) { [weak self] error in
      if error != nil {
        self?.queue.async {
          guard let self, self.connectionGeneration == generation else { return }
          self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
        }
      }
    }
  }

  private func sendOpen(port: UInt16, callbacks: StreamCallbacks, onReusedConnection: Bool) {
    guard let task else {
      callbacks.onOpenError(.environment)
      return
    }
    let generation = connectionGeneration
    while nextStreamId == 0 || streams[nextStreamId] != nil {
      nextStreamId = nextStreamId == UInt32.max ? 1 : nextStreamId + 1
    }
    let streamId = nextStreamId
    nextStreamId = nextStreamId == UInt32.max ? 1 : nextStreamId + 1
    let handle = BottegaMuxStreamHandle(streamId: streamId, client: self)
    let entry = ActiveStream(
      onReusedConnection: onReusedConnection,
      handle: handle,
      callbacks: callbacks
    )
    if openTimeout > 0 {
      let timeoutWork = DispatchWorkItem { [weak self] in
        guard let self,
          self.connectionGeneration == generation,
          let current = self.streams[streamId],
          current === entry,
          !current.opened
        else { return }
        T3TunnelDiagnostics.shared.note { $0.tunnelError = "mux open timed out" }
        self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
      }
      entry.openTimeoutWork = timeoutWork
      queue.asyncAfter(deadline: .now() + openTimeout, execute: timeoutWork)
    }
    streams[streamId] = entry
    let payload = Data([UInt8((port >> 8) & 0xff), UInt8(port & 0xff)])
    let frame = Self.encodeFrame(type: muxFrameOpen, streamId: streamId, payload: payload)
    task.send(.data(frame)) { [weak self] error in
      if error != nil {
        self?.queue.async {
          guard let self, self.connectionGeneration == generation else { return }
          self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
        }
      }
    }
  }

  private func receiveLoop(_ ws: URLSessionWebSocketTask, generation: UInt64) {
    ws.receive { [weak self] result in
      self?.queue.async {
        guard let self, self.connectionGeneration == generation, self.task === ws else { return }
        switch result {
        case .failure:
          self.teardownConnection(failure: .environment, allowProactiveReconnect: true)
        case .success(let message):
          let data: Data
          switch message {
          case .data(let bytes): data = bytes
          case .string(let text): data = Data(text.utf8)
          @unknown default: data = Data()
          }
          self.handleIncomingFrame(data)
          self.receiveLoop(ws, generation: generation)
        }
      }
    }
  }

  private func handleIncomingFrame(_ data: Data) {
    guard data.count >= 5 else { return }
    lastReceivedAt = ProcessInfo.processInfo.systemUptime
    pingTimeoutWork?.cancel()
    pingTimeoutWork = nil
    pendingReconnectTarget = nil
    let type = data[data.startIndex]
    let s1 = UInt32(data[data.startIndex + 1]) << 24
    let s2 = UInt32(data[data.startIndex + 2]) << 16
    let s3 = UInt32(data[data.startIndex + 3]) << 8
    let s4 = UInt32(data[data.startIndex + 4])
    let streamId = s1 | s2 | s3 | s4
    let payload = data.dropFirst(5)

    switch type {
    case muxFrameOpenOk:
      guard let stream = streams[streamId], !stream.opened else { return }
      stream.cancelOpenTimeout()
      stream.opened = true
      let flags = payload.first ?? 0
      let isArtifactService = (flags & muxOpenFlagArtifactService) != 0
      stream.callbacks.onOpen(stream.handle, isArtifactService)

    case muxFrameOpenErr:
      guard let stream = streams.removeValue(forKey: streamId) else { return }
      stream.cancelOpenTimeout()
      stream.failPendingSend(URLError(.cannotConnectToHost))
      let code = payload.first ?? 0
      if code == muxErrPortRefused {
        stream.callbacks.onOpenError(.portRefused)
      } else if code == muxErrDisabled {
        stream.callbacks.onOpenError(.environment)
      } else {
        stream.callbacks.onOpenError(.environment)
      }

    case muxFrameData:
      guard let stream = streams[streamId] else { return }
      if !payload.isEmpty {
        stream.callbacks.onData(Data(payload))
      }

    case muxFrameDataDeflated:
      guard let stream = streams[streamId], payload.count >= 4 else { return }
      let base = payload.startIndex
      let rawLen =
        (Int(payload[base]) << 24)
        | (Int(payload[base + 1]) << 16)
        | (Int(payload[base + 2]) << 8)
        | Int(payload[base + 3])
      guard rawLen > 0, rawLen <= muxMaxDeflateRawBytes,
        let inflated = Self.inflateRaw(Data(payload.dropFirst(4)), expectedLength: rawLen)
      else {
        streams.removeValue(forKey: streamId)
        stream.failPendingSend(URLError(.cannotDecodeRawData))
        sendControl(type: muxFrameReset, streamId: streamId)
        stream.callbacks.onReset()
        return
      }
      stream.callbacks.onData(inflated)

    case muxFrameWindow:
      guard let stream = streams[streamId], payload.count >= 4 else { return }
      let base = payload.startIndex
      let delta =
        (Int(payload[base]) << 24)
        | (Int(payload[base + 1]) << 16)
        | (Int(payload[base + 2]) << 8)
        | Int(payload[base + 3])
      if delta > 0 {
        stream.sendWindow = min(stream.sendWindow + delta, muxMaxWindowBytes)
        flushPendingSend(streamId: streamId, stream: stream)
      }

    case muxFrameEof:
      guard let stream = streams[streamId] else { return }
      stream.callbacks.onEof()

    case muxFrameReset:
      guard let stream = streams.removeValue(forKey: streamId) else { return }
      stream.cancelOpenTimeout()
      stream.failPendingSend(URLError(.networkConnectionLost))
      if stream.opened {
        stream.callbacks.onReset()
      } else {
        stream.callbacks.onOpenError(.environment)
      }

    case muxFramePing:
      sendControl(type: muxFramePong, streamId: 0, payload: Data(payload))

    case muxFramePong:
      break

    default:
      break
    }
  }

  private func teardownConnection(failure: BottegaMuxOpenFailure, allowProactiveReconnect: Bool) {
    connectionGeneration &+= 1
    connectTimeoutWork?.cancel()
    connectTimeoutWork = nil
    pingWork?.cancel()
    pingWork = nil
    pingTimeoutWork?.cancel()
    pingTimeoutWork = nil
    let reconnect = pendingReconnectTarget
    pendingReconnectTarget = nil
    if let old = task {
      BottegaTunnelWebSocketSession.shared.close(old)
      task = nil
    }
    connecting = false
    connected = false
    activeBaseKey = nil
    failPending(with: failure)
    let active = streams
    streams.removeAll()
    var hadUnopenedReusedStream = false
    for stream in active.values {
      stream.cancelOpenTimeout()
      stream.failPendingSend(URLError(.networkConnectionLost))
      if stream.opened {
        stream.callbacks.onReset()
      } else if failure == .environment, stream.onReusedConnection {
        hadUnopenedReusedStream = true
        stream.callbacks.onOpenError(.staleConnection)
      } else {
        stream.callbacks.onOpenError(failure)
      }
    }
    if allowProactiveReconnect,
      !hadUnopenedReusedStream,
      failure == .environment,
      !connecting,
      !connected,
      pendingOpens.isEmpty,
      let reconnect,
      unsupportedBaseKey != reconnect.baseKey
    {
      connectMux(baseUrl: reconnect.baseUrl, baseKey: reconnect.baseKey)
    }
  }

  private func failPending(with failure: BottegaMuxOpenFailure) {
    let queued = pendingOpens
    pendingOpens = []
    for item in queued {
      item.callbacks.onOpenError(failure)
    }
  }

  static func encodeFrame(type: UInt8, streamId: UInt32, payload: Data) -> Data {
    var out = Data(capacity: 5 + payload.count)
    out.append(type)
    out.append(UInt8((streamId >> 24) & 0xff))
    out.append(UInt8((streamId >> 16) & 0xff))
    out.append(UInt8((streamId >> 8) & 0xff))
    out.append(UInt8(streamId & 0xff))
    out.append(payload)
    return out
  }

  static func inflateRaw(_ compressed: Data, expectedLength: Int) -> Data? {
    var dst = Data(count: expectedLength)
    let decodedCount = compressed.withUnsafeBytes { srcPtr in
      dst.withUnsafeMutableBytes { dstPtr in
        guard let srcBase = srcPtr.bindMemory(to: UInt8.self).baseAddress,
          let dstBase = dstPtr.bindMemory(to: UInt8.self).baseAddress
        else { return 0 }
        return compression_decode_buffer(
          dstBase,
          expectedLength,
          srcBase,
          compressed.count,
          nil,
          COMPRESSION_ZLIB
        )
      }
    }
    guard decodedCount == expectedLength else { return nil }
    return dst
  }

  private static func muxEndpointUrl(from baseUrl: String) -> URL? {
    guard var components = URLComponents(string: baseUrl) else { return nil }
    if components.path.hasSuffix("/api/preview/tunnel") {
      components.path += "/mux"
    } else if !components.path.hasSuffix("/api/preview/tunnel/mux") {
      return nil
    }
    return components.url
  }

  private static func baseOriginKey(_ baseUrl: String) -> String {
    guard let components = URLComponents(string: baseUrl) else { return baseUrl }
    return "\(components.scheme ?? "")://\(components.host ?? ""):\(components.port ?? 0)\(components.path)"
  }
}
