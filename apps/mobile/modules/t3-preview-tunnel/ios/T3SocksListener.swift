import Foundation
import Network

/// A SOCKS5 listener on 127.0.0.1 that carries each loopback CONNECT over one WebSocket to the
/// environment's /api/preview/tunnel. It never connects anywhere on this device, so a tunnel
/// that fails is a connection error, never one of this device's own servers.
final class T3SocksListener {
  typealias AccessRequest = (@escaping (String?) -> Void) -> Void

  private let queue = DispatchQueue(label: "com.t3tools.preview-tunnel")
  // bottega: Synchronize the connection map across per-connection queues.
  private let stateLock = NSLock()
  private let environmentId: String
  private let muxClient: BottegaTunnelMuxClient?
  private let assetCache: BottegaTunnelAssetCache?
  private let requestAccess: AccessRequest
  private var listener: NWListener?
  // bottega: NWListener.cancel() returns before the port is available again.
  private var listenerClosed: DispatchGroup?
  private var connections: [ObjectIdentifier: T3SocksConnection] = [:]
  // bottega: Track the latest result independently for each preview port.
  let outcomes = BottegaTunnelOutcomes()

  // bottega: Accept optional environment context, persistent mux client, and disk asset cache.
  init(
    environmentId: String = "",
    muxClient: BottegaTunnelMuxClient? = nil,
    assetCache: BottegaTunnelAssetCache? = nil,
    requestAccess: @escaping AccessRequest
  ) {
    self.environmentId = environmentId
    self.muxClient = muxClient
    self.assetCache = assetCache
    self.requestAccess = requestAccess
  }

  var isListening: Bool { listener?.state == .ready }

  /// `port` asks for a specific port, so a restarted listener keeps the address WebKit was given.
  /// `onFailed` runs when iOS tears the socket down, as it can while the app is in the background.
  func start(
    port: UInt16? = nil,
    onReady: @escaping (UInt16) -> Void,
    onFailed: @escaping () -> Void = {}
  ) {
    let parameters = NWParameters.tcp
    parameters.allowLocalEndpointReuse = true
    parameters.requiredLocalEndpoint = .hostPort(
      host: "127.0.0.1", port: port.flatMap(NWEndpoint.Port.init(rawValue:)) ?? .any
    )
    guard let listener = try? NWListener(using: parameters) else { return onFailed() }
    // bottega: Replace only the accepting socket. Other tabs keep their active streams.
    let previous = self.listener
    let previousClosed = listenerClosed
    let closed = DispatchGroup()
    closed.enter()
    listenerClosed = closed
    self.listener = listener
    listener.stateUpdateHandler = { [weak listener] state in
      switch state {
      case .ready: if let port = listener?.port?.rawValue { onReady(port) }
      case .failed: onFailed()
      // bottega: Start the replacement after Network releases the old binding.
      case .cancelled: closed.leave()
      default: break
      }
    }
    listener.newConnectionHandler = { [weak self] connection in
      T3TunnelDiagnostics.shared.note { $0.accepted += 1 }
      guard let self else { return connection.cancel() }
      // bottega: Give each socket its own serial queue and pass Bottega mux/cache helpers.
      let connectionQueue = DispatchQueue(label: "com.t3tools.preview-tunnel.conn")
      let socks = T3SocksConnection(
        connection: connection,
        queue: connectionQueue,
        environmentId: environmentId,
        muxClient: muxClient,
        assetCache: assetCache,
        requestAccess: requestAccess,
        // bottega: Record the destination even when a different preview is active.
        onOutcome: outcomes.record,
        onClose: { [weak self] socks in
          self?.stateLock.withLock { _ = self?.connections.removeValue(forKey: ObjectIdentifier(socks)) }
        }
      )
      stateLock.withLock { self.connections[ObjectIdentifier(socks)] = socks }
      socks.start()
    }
    // bottega: WebKit keeps the same proxy port throughout the environment's lifetime.
    if let previous, let previousClosed {
      previousClosed.notify(queue: queue) { [queue] in listener.start(queue: queue) }
      previous.cancel()
    } else {
      listener.start(queue: queue)
    }
  }

  func stop() {
    queue.async { [self] in
      listener?.cancel()
      let active = stateLock.withLock { () -> [T3SocksConnection] in
        let values = Array(connections.values)
        connections.removeAll()
        return values
      }
      for socks in active { socks.closeAsync() }
    }
  }
}

enum T3TunnelFailure: String {
  case environment
  case port
  case outdated
}

extension T3TunnelFailure {
  /// The environment marks a dead or blocked port. A server from before the tunnel answers the
  /// route like any other page; anything else, such as a proxy's 502, means it is out of reach.
  static func classify(status: Int?, portRefused: Bool) -> T3TunnelFailure {
    if portRefused { return .port }
    guard let status else { return .environment }
    return (200..<300).contains(status) || status == 404 ? .outdated : .environment
  }
}

private let replySucceeded: UInt8 = 0
private let replyFailure: UInt8 = 1
private let replyNotAllowed: UInt8 = 2
private let replyCommandNotSupported: UInt8 = 7
private let replyAddressNotSupported: UInt8 = 8

private func socksReply(_ code: UInt8) -> Data { Data([5, code, 0, 1, 0, 0, 0, 0, 0, 0]) }

// The webview names the host as typed, so IP literals can also arrive as domain names.
private func isLoopbackName(_ name: String) -> Bool {
  let name = name.lowercased()
  if name == "localhost" || name.hasSuffix(".localhost") { return true }
  if name == T3Loopback.standInHost { return true }
  if let address = IPv4Address(name) { return address.rawValue.first == 127 }
  if let address = IPv6Address(name) { return address.isLoopback }
  return false
}

private enum SocksRequest {
  case connect(port: UInt16, consumed: Int)
  case refuse(UInt8)
}

/// Nil until the whole request has arrived.
private func parseConnect(_ data: [UInt8]) -> SocksRequest? {
  guard data.count >= 5 else { return nil }
  let hostLength: Int
  switch data[3] {
  case 1: hostLength = 4
  case 4: hostLength = 16
  case 3: hostLength = 1 + Int(data[4])
  default: return .refuse(replyAddressNotSupported)
  }
  let end = 4 + hostLength + 2
  guard data.count >= end else { return nil }
  guard data[0] == 5, data[1] == 1 else { return .refuse(replyCommandNotSupported) }
  let host = Array(data[4..<(4 + hostLength)])
  let loopback: Bool
  switch data[3] {
  case 1: loopback = host[0] == 127
  case 4: loopback = IPv6Address(Data(host))?.isLoopback ?? false
  default: loopback = isLoopbackName(String(decoding: host.dropFirst(), as: UTF8.self))
  }
  guard loopback else { return .refuse(replyNotAllowed) }
  let port = UInt16(data[end - 2]) << 8 | UInt16(data[end - 1])
  return .connect(port: port, consumed: end)
}

private final class T3SocksConnection {
  private let connection: NWConnection
  private let queue: DispatchQueue
  // bottega: Optional Bottega mux/cache transport context.
  private let environmentId: String
  private let muxClient: BottegaTunnelMuxClient?
  private let assetCache: BottegaTunnelAssetCache?
  private let requestAccess: T3SocksListener.AccessRequest
  // bottega: Keep the SOCKS destination with its outcome.
  private let onOutcome: (BottegaTunnelOutcome) -> Void
  private let onClose: (T3SocksConnection) -> Void
  private var received: [UInt8] = []
  private var greeted = false
  private var tunnel: URLSessionWebSocketTask?
  private var bottegaStream: BottegaSocksStream?
  private var closed = false
  // Plain HTTP only: the page names the stand-in host, the environment's servers expect localhost.
  private var toServer = T3HostSwap(from: T3Loopback.standInHost, to: "localhost")
  private var toPage = T3HostSwap(from: "localhost", to: T3Loopback.standInHost)

  init(
    connection: NWConnection,
    queue: DispatchQueue,
    environmentId: String,
    muxClient: BottegaTunnelMuxClient?,
    assetCache: BottegaTunnelAssetCache?,
    requestAccess: @escaping T3SocksListener.AccessRequest,
    // bottega: Scope failures by destination port.
    onOutcome: @escaping (BottegaTunnelOutcome) -> Void,
    onClose: @escaping (T3SocksConnection) -> Void
  ) {
    self.connection = connection
    self.queue = queue
    self.environmentId = environmentId
    self.muxClient = muxClient
    self.assetCache = assetCache
    self.requestAccess = requestAccess
    self.onOutcome = onOutcome
    self.onClose = onClose
  }

  func start() {
    connection.stateUpdateHandler = { [weak self] state in
      switch state {
      case .failed, .cancelled: self?.close()
      default: break
      }
    }
    connection.start(queue: queue)
    readHandshake()
  }

  // bottega: Allow T3SocksListener.stop() to tear down a socket safely on its own queue.
  func closeAsync() {
    queue.async { [self] in close() }
  }

  func close() {
    guard !closed else { return }
    closed = true
    // bottega: Close Bottega mux/cache stream if active.
    if let stream = bottegaStream {
      bottegaStream = nil
      stream.close()
    }
    // bottega: Cancel through the shared delegate session so pending open callbacks are dropped.
    if let tunnel { BottegaTunnelWebSocketSession.shared.close(tunnel) }
    connection.cancel()
    onClose(self)
  }

  /// Sends the final bytes, then closes once they are written.
  private func finish(_ data: Data?) {
    connection.send(
      content: data, contentContext: .finalMessage, isComplete: true,
      completion: .contentProcessed { [weak self] _ in self?.queue.async { self?.close() } }
    )
  }

  private func readHandshake() {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) {
      [weak self] data, _, isComplete, error in
      guard let self, !closed else { return }
      if let data { received.append(contentsOf: data) }
      if !greeted {
        guard received.count >= 2, received.count >= 2 + Int(received[1]) else {
          return isComplete || error != nil ? close() : readHandshake()
        }
        let methods = received[2..<(2 + Int(received[1]))]
        guard received[0] == 5, methods.contains(0) else { return finish(Data([5, 0xff])) }
        connection.send(content: Data([5, 0]), completion: .idempotent)
        received.removeFirst(2 + Int(received[1]))
        greeted = true
      }
      switch parseConnect(received) {
      case nil:
        if isComplete || error != nil { close() } else { readHandshake() }
      case .refuse(let code):
        T3TunnelDiagnostics.shared.note { $0.refused = "\(code)" }
        finish(socksReply(code))
      case .connect(let port, let consumed):
        received.removeFirst(consumed)
        // bottega: Route through multiplexed tunnel + persistent immutable asset cache when configured.
        if muxClient != nil || assetCache != nil {
          let early = received
          received = []
          let stream = BottegaSocksStream(
            connection: connection,
            queue: queue,
            environmentId: environmentId,
            port: port,
            earlyBytes: early,
            muxClient: muxClient,
            assetCache: assetCache,
            requestAccess: requestAccess,
            // bottega: Carry the port through both mux and legacy transports.
            onOutcome: { [onOutcome] failure in
              onOutcome(BottegaTunnelOutcome(port: port, failure: failure))
            },
            onClose: { [weak self] in self?.close() }
          )
          bottegaStream = stream
          stream.start()
          return
        }
        T3TunnelDiagnostics.shared.note { $0.asked += 1 }
        requestAccess { [weak self] url in
          T3TunnelDiagnostics.shared.note { url == nil ? ($0.denied += 1) : ($0.granted += 1) }
          self?.queue.async { self?.openTunnel(base: url, port: port) }
        }
      }
    }
  }

  private func openTunnel(base: String?, port: UInt16) {
    guard !closed else { return }
    // bottega: Keep the non-mux listener's outcomes scoped to the same port.
    let report = { [onOutcome] (failure: T3TunnelFailure?) in
      onOutcome(BottegaTunnelOutcome(port: port, failure: failure))
    }
    guard let base, var components = URLComponents(string: base) else {
      report(.environment)
      return finish(socksReply(replyFailure))
    }
    components.queryItems = (components.queryItems ?? []) + [
      URLQueryItem(name: "port", value: String(port))
    ]
    guard let url = components.url else { return finish(socksReply(replyFailure)) }
    // bottega: Open on WebSocket upgrade without an extra ping/pong round-trip.
    let tunnel = BottegaTunnelWebSocketSession.shared.open(url: url, timeoutInterval: 15) {
      [weak self] error in
      if let error { T3TunnelDiagnostics.shared.note { $0.tunnelError = error.localizedDescription } }
      self?.queue.async {
        guard let self, !self.closed, let tunnel = self.tunnel else { return }
        if error != nil {
          let response = tunnel.response as? HTTPURLResponse
          // bottega: Report this connection's destination.
          report(
            T3TunnelFailure.classify(
              status: response?.statusCode,
              portRefused: response?.value(forHTTPHeaderField: "x-t3-tunnel-port-refused") != nil
            ))
          return self.finish(socksReply(replyFailure))
        }
        // bottega: Record a success for this port.
        report(nil)
        self.connection.send(content: socksReply(replySucceeded), completion: .idempotent)
        if !self.received.isEmpty {
          let early = Data(self.received)
          self.received = []
          tunnel.send(.data(self.swapToServer(early))) { _ in }
        }
        self.pumpToTunnel(tunnel)
        self.pumpFromTunnel(tunnel)
      }
    }
    self.tunnel = tunnel
  }

  /// The page's first bytes decide: a TLS handshake is left alone, anything else is plain HTTP.
  private func swapToServer(_ data: Data) -> Data {
    if !toServer.isDecided {
      let plain = data.first != 0x16
      toServer.decide(plain)
      toPage.decide(plain)
    }
    return toServer.isEnabled ? toServer.apply(data) : data
  }

  // Each direction asks for the next chunk only after the previous one is written, so a slow
  // side slows the other instead of piling up in memory.
  private func pumpToTunnel(_ tunnel: URLSessionWebSocketTask) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
      [weak self] data, _, isComplete, error in
      guard let self, !closed else { return }
      if let data, !data.isEmpty {
        let data = swapToServer(data)
        tunnel.send(.data(data)) { [weak self] error in
          self?.queue.async {
            guard let self, !self.closed else { return }
            if error != nil { self.close() } else if isComplete { self.close() } else {
              self.pumpToTunnel(tunnel)
            }
          }
        }
      } else if isComplete || error != nil {
        close()
      } else {
        pumpToTunnel(tunnel)
      }
    }
  }

  private func pumpFromTunnel(_ tunnel: URLSessionWebSocketTask) {
    tunnel.receive { [weak self] result in
      self?.queue.async {
        guard let self, !self.closed else { return }
        switch result {
        case .failure:
          // The environment closed its side; flush what the page has not read yet.
          self.finish(nil)
        case .success(let message):
          let data: Data
          switch message {
          case .data(let bytes): data = bytes
          case .string(let text): data = Data(text.utf8)
          @unknown default: data = Data()
          }
          self.connection.send(
            content: self.toPage.isEnabled ? self.toPage.apply(data) : data,
            completion: .contentProcessed { [weak self] error in
              self?.queue.async {
                guard let self, !self.closed else { return }
                if error != nil { self.close() } else { self.pumpFromTunnel(tunnel) }
              }
            }
          )
        }
      }
    }
  }
}

/// Swaps one string for another of the same length within each chunk. Holding back a partial
/// match could stall a reply ending in its first letters, so one split across chunks is missed;
/// the Host header always arrives whole.
struct T3HostSwap {
  private let from: [UInt8]
  private let to: [UInt8]
  private(set) var isDecided = false
  private(set) var isEnabled = false

  init(from: String, to: String) {
    self.from = Array(from.utf8)
    self.to = Array(to.utf8)
    precondition(self.from.count == self.to.count, "a swap must keep message lengths")
  }

  mutating func decide(_ enabled: Bool) {
    isDecided = true
    isEnabled = enabled
  }

  func apply(_ data: Data) -> Data {
    // bottega: Zero-copy C memmem replacement avoids debug-build CPU stalls on large JS bundles.
    BottegaHostSwap.apply(data, from: from, to: to)
  }
}

// What the proxy saw, shown with the page error so a report carries it.
final class T3TunnelDiagnostics {
  struct Counts {
    var accepted = 0
    var asked = 0
    var granted = 0
    var denied = 0
    var refused = "-"
    var tunnelError = "-"
  }

  static let shared = T3TunnelDiagnostics()
  private let lock = NSLock()
  private var counts = Counts()

  func note(_ update: (inout Counts) -> Void) { lock.withLock { update(&counts) } }
  var summary: String {
    lock.withLock {
      "accepted \(counts.accepted), asked \(counts.asked), granted \(counts.granted), denied \(counts.denied), refused \(counts.refused), tunnel \(counts.tunnelError)"
    }
  }
}
