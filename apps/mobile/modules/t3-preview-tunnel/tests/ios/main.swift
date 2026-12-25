// [INPUT]: T3SocksListener and BottegaTunnelWebSocketSession compiled against a local loopback WebSocket server.
// [OUTPUT]: Verifies parked artifact presentation, WebSocket open handling, host rewriting, listener recovery, and scoped refusal classification.
// [POS]: Native Swift test suite for the iOS preview tunnel SOCKS5 proxy.
// [PROTOCOL]: Update this header when making changes.

import Compression
import CryptoKit
import Foundation
import Network

enum T3Loopback {
  static let standInHost = "t3lo.test"
}

func check(_ passed: Bool, _ message: String) {
  if !passed {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
  }
}

MainActor.assumeIsolated {
  let page = "http://127.0.0.1:9876/a/art_0123456789"
  let preload = URL(string: "http://t3lo.test:9876/a/art_0123456789?bottegaPreload=1")
  check(BottegaTunnelPageBridge.matchesArtifact(preload, expected: page), "A preloaded editor should match its shell")
  for other in [
    "http://t3lo.test:9876/a/art_9876543210",
    "http://t3lo.test:9877/a/art_0123456789",
    "http://example.org:9876/a/art_0123456789",
    "http://t3lo.test:9876/a/art_0123456789/other",
  ] {
    check(!BottegaTunnelPageBridge.matchesArtifact(URL(string: other), expected: page),
      "A navigated editor must not be revealed")
  }
}

do {
  var surface = BottegaArtifactPresentation()
  surface.commit(routeKey: "space", active: false)
  check(!surface.request(routeKey: "chat"), "A different toolbar must not be revealed")
  check(surface.request(routeKey: "space"), "A parked editor should accept the first tap")
  check(!surface.request(routeKey: "space"), "A second tap must not schedule another frame")
  surface.commit(routeKey: "chat", active: false)
  surface.displayFrame(eligible: true)
  check(surface.phase == .parked, "A covered route must discard its pending reveal")
  check(surface.request(routeKey: "chat"), "The new route can request its own reveal")
  surface.displayFrame(eligible: false)
  check(surface.phase == .parked, "A handoff or eviction must cancel the reveal")
  check(surface.request(routeKey: "chat"), "A canceled reveal should not block reopening")
  surface.displayFrame(eligible: true)
  check(surface.phase == .preview, "The first frame must not activate the editor")
  surface.commit(routeKey: "chat", active: true)
  check(surface.phase == .active, "React enables editor interaction")
  surface.commit(routeKey: "chat", active: false)
  check(surface.request(routeKey: "chat"), "A closed editor can be reopened")
  surface.commit(routeKey: "chat", active: true)
  surface.commit(routeKey: "chat", active: false)
  surface.displayFrame(eligible: true)
  check(surface.phase == .parked, "A late frame must never reopen a closed editor")
}

/// Minimal RFC 6455 WebSocket server that relays binary frames directly to a fixed HTTP reply
/// and intentionally never replies to WebSocket Ping frames, verifying the tunnel opens on the
/// HTTP 101 upgrade instead of waiting on an extra ping/pong round-trip.
final class MockTunnelServer: @unchecked Sendable {
  private let queue = DispatchQueue(label: "mock-tunnel-server")
  private var listener: NWListener?
  private let replyBody: Data
  private let refuseResponse: String?
  private let lock = NSLock()
  private var seenRequests: [String] = []
  private var seenPaths: [String] = []
  private var sawPing = false

  init(replyBody: Data, refuseResponse: String? = nil) {
    self.replyBody = replyBody
    self.refuseResponse = refuseResponse
  }

  var requests: [String] { lock.withLock { seenRequests } }
  var paths: [String] { lock.withLock { seenPaths } }
  var receivedPing: Bool { lock.withLock { sawPing } }

  func start() -> UInt16 {
    let ready = DispatchSemaphore(value: 0)
    var boundPort: UInt16 = 0
    let params = NWParameters.tcp
    params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    let listener = try! NWListener(using: params)
    self.listener = listener
    listener.stateUpdateHandler = { state in
      if case .ready = state, let port = listener.port?.rawValue {
        boundPort = port
        ready.signal()
      }
    }
    listener.newConnectionHandler = { [weak self] conn in
      self?.serve(conn)
    }
    listener.start(queue: queue)
    check(ready.wait(timeout: .now() + 5) == .success, "MockTunnelServer failed to bind")
    return boundPort
  }

  func stop() {
    listener?.cancel()
  }

  private func serve(_ conn: NWConnection) {
    conn.start(queue: queue)
    var buffer = Data()
    func readUpgrade() {
      conn.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, _, _ in
        guard let self, let data else { return }
        buffer.append(data)
        guard let range = buffer.range(of: Data("\r\n\r\n".utf8)) else {
          return readUpgrade()
        }
        let headerText = String(decoding: buffer[..<range.lowerBound], as: UTF8.self)
        let lines = headerText.components(separatedBy: "\r\n")
        let path = lines.first?.split(separator: " ").dropFirst().first.map(String.init) ?? ""
        self.lock.withLock { self.seenPaths.append(path) }
        if let refuseResponse = self.refuseResponse {
          conn.send(content: Data(refuseResponse.utf8), completion: .contentProcessed { _ in
            conn.cancel()
          })
          return
        }
        let keyLine = lines.first { $0.lowercased().hasPrefix("sec-websocket-key:") } ?? ""
        let key = keyLine.split(separator: ":", maxSplits: 1).last?.trimmingCharacters(in: .whitespaces) ?? ""
        let acceptDigest = Insecure.SHA1.hash(data: Data((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8))
        let accept = Data(acceptDigest).base64EncodedString()
        let response = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(accept)\r\n\r\n"
        var remaining = Array(buffer[range.upperBound...])
        conn.send(content: Data(response.utf8), completion: .contentProcessed { [weak self] _ in
          self?.readFrames(conn, buffer: &remaining)
        })
      }
    }
    readUpgrade()
  }

  private func readFrames(_ conn: NWConnection, buffer: inout [UInt8]) {
    func parse() -> Bool {
      guard buffer.count >= 2 else { return false }
      let opcode = buffer[0] & 0x0f
      let masked = (buffer[1] & 0x80) != 0
      var length = Int(buffer[1] & 0x7f)
      var offset = 2
      if length == 126 {
        guard buffer.count >= 4 else { return false }
        length = Int(buffer[2]) << 8 | Int(buffer[3])
        offset = 4
      } else if length == 127 {
        guard buffer.count >= 10 else { return false }
        length = 0
        for byte in buffer[2..<10] { length = (length << 8) | Int(byte) }
        offset = 10
      }
      let maskBytes = masked ? 4 : 0
      guard buffer.count >= offset + maskBytes + length else { return false }
      var payload = Array(buffer[(offset + maskBytes)..<(offset + maskBytes + length)])
      if masked {
        let mask = Array(buffer[offset..<(offset + 4)])
        for i in 0..<payload.count { payload[i] ^= mask[i % 4] }
      }
      buffer.removeFirst(offset + maskBytes + length)
      if opcode == 0x9 {
        // Record Ping and intentionally do NOT send Pong.
        lock.withLock { sawPing = true }
      } else if opcode == 0x1 || opcode == 0x2 {
        let text = String(decoding: payload, as: UTF8.self)
        lock.withLock { seenRequests.append(text) }
        conn.send(content: Self.makeBinaryFrame(replyBody), completion: .contentProcessed { _ in
          conn.send(content: Self.makeCloseFrame(), completion: .contentProcessed { _ in
            conn.cancel()
          })
        })
      }
      return true
    }

    while parse() {}
    var nextBuffer = buffer
    conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, _ in
      guard let self else { return }
      if let data, !data.isEmpty {
        nextBuffer.append(contentsOf: data)
        self.readFrames(conn, buffer: &nextBuffer)
      } else if isComplete {
        conn.cancel()
      }
    }
  }

  private static func makeBinaryFrame(_ payload: Data) -> Data {
    var frame = Data([0x82])
    if payload.count < 126 {
      frame.append(UInt8(payload.count))
    } else {
      frame.append(126)
      frame.append(UInt8((payload.count >> 8) & 0xff))
      frame.append(UInt8(payload.count & 0xff))
    }
    frame.append(payload)
    return frame
  }

  private static func makeCloseFrame() -> Data { Data([0x88, 0x00]) }
}

func runSocksHttp(
  socksPort: UInt16,
  host: String,
  destPort: UInt16,
  httpRequest: String
) -> (socksStatus: UInt8, response: String) {
  let queue = DispatchQueue(label: "socks-client")
  let done = DispatchSemaphore(value: 0)
  let conn = NWConnection(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: socksPort)!, using: .tcp)
  var socksStatus: UInt8 = 0xff
  var response = Data()

  func readExact(_ count: Int, into buf: Data = Data(), then: @escaping (Data?) -> Void) {
    if buf.count >= count { return then(buf) }
    conn.receive(minimumIncompleteLength: 1, maximumLength: 4096) { data, _, isComplete, error in
      var next = buf
      if let data { next.append(data) }
      if next.count >= count { return then(next) }
      if isComplete || error != nil { return then(nil) }
      readExact(count, into: next, then: then)
    }
  }

  func drainResponse() {
    conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
      if let data { response.append(data) }
      if isComplete || error != nil {
        conn.cancel()
        done.signal()
      } else {
        drainResponse()
      }
    }
  }

  conn.stateUpdateHandler = { state in
    if case .ready = state {
      conn.send(content: Data([5, 1, 0]), completion: .idempotent)
      readExact(2) { greeting in
        guard let greeting, greeting[0] == 5, greeting[1] == 0 else {
          conn.cancel()
          done.signal()
          return
        }
        let hostBytes = Array(host.utf8)
        var req = Data([5, 1, 0, 3, UInt8(hostBytes.count)])
        req.append(contentsOf: hostBytes)
        req.append(UInt8((destPort >> 8) & 0xff))
        req.append(UInt8(destPort & 0xff))
        conn.send(content: req, completion: .idempotent)
        readExact(10) { reply in
          guard let reply else {
            conn.cancel()
            done.signal()
            return
          }
          socksStatus = reply[1]
          if socksStatus != 0 {
            conn.cancel()
            done.signal()
            return
          }
          conn.send(content: Data(httpRequest.utf8), completion: .idempotent)
          drainResponse()
        }
      }
    } else if case .failed = state {
      done.signal()
    }
  }
  conn.start(queue: queue)
  check(done.wait(timeout: .now() + 5) == .success, "SOCKS5 HTTP exchange timed out")
  return (socksStatus, String(decoding: response, as: UTF8.self))
}

// End-to-end SOCKS5 tunnel test:
// 1. Opens immediately on WebSocket upgrade without sending an extra Ping round-trip.
// 2. Rewrites `t3lo.test` <-> `localhost` while leaving literal `127.0.0.1` body text untouched.
// 3. Refuses non-loopback destinations.
do {
  let jsonBody = #"{"page":"http://localhost:49444/design/abc/?open_artifact_shell=http%3A%2F%2Flocalhost%3A57077","literal":"127.0.0.1"}"#
  let httpReply = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: http://localhost:57077\r\nContent-Length: \(jsonBody.utf8.count)\r\nConnection: close\r\n\r\n\(jsonBody)"
  let server = MockTunnelServer(replyBody: Data(httpReply.utf8))
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "T3SocksListener failed to bind")

  let request = "GET /api/open-artifact.artifacts.boot HTTP/1.1\r\nHost: t3lo.test:57077\r\nOrigin: http://t3lo.test:57077\r\n\r\n"
  let result = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 57077, httpRequest: request)
  check(result.socksStatus == 0, "Expected SOCKS5 success, got status \(result.socksStatus)")
  check(!server.receivedPing, "Tunnel should open on WebSocket upgrade without an extra Ping RTT")
  check(
    server.requests.first?.contains("Host: localhost:57077\r\nOrigin: http://localhost:57077") == true,
    "Server did not receive localhost Host/Origin: \(server.requests.first ?? "none")"
  )
  let expectedBody = #"{"page":"http://t3lo.test:49444/design/abc/?open_artifact_shell=http%3A%2F%2Ft3lo.test%3A57077","literal":"127.0.0.1"}"#
  check(
    result.response.contains("Access-Control-Allow-Origin: http://t3lo.test:57077"),
    "Response header localhost was not rewritten to t3lo.test: \(result.response)"
  )
  check(
    result.response.contains(expectedBody),
    "Response body did not preserve literal 127.0.0.1 while rewriting localhost: \(result.response)"
  )

  let externalResult = runSocksHttp(
    socksPort: socksPort,
    host: "example.com",
    destPort: 80,
    httpRequest: ""
  )
  check(externalResult.socksStatus == 2, "Expected non-loopback host to be refused with status 2, got \(externalResult.socksStatus)")

  // WebKit keeps the proxy port across suspension even if the old listener still says ready.
  let boundPort = socksPort
  listener.start(port: boundPort, onReady: { port in
    check(port == boundPort, "Recovery changed the port configured in WebKit")
    socksReady.signal()
  }, onFailed: { check(false, "The old listener blocked recovery on the same port") })
  check(socksReady.wait(timeout: .now() + 5) == .success, "Recovery did not finish binding")
  let recovered = runSocksHttp(socksPort: boundPort, host: "t3lo.test", destPort: 57077, httpRequest: request)
  check(recovered.response.contains(expectedBody), "The recovered listener did not serve the page")
}

// Verify WebSocket upgrade failures classify port-refused and environment errors via URLSessionWebSocketDelegate.
do {
  let refuse = "HTTP/1.1 404 Not Found\r\nx-t3-tunnel-port-refused: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
  let server = MockTunnelServer(replyBody: Data(), refuseResponse: refuse)
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Refusal test listener failed to bind")

  let target = URL(string: "http://t3lo.test:59999/a/art_0123456789")!
  let failed = BottegaTunnelLoad(request: URLRequest(url: target), outcomes: listener.outcomes)
  let result = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 59999, httpRequest: "")
  check(result.socksStatus == 1, "Expected SOCKS5 general failure 1 on refused port, got \(result.socksStatus)")
  // A concurrent tab can finish before WebKit delivers the first failure.
  _ = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 59998, httpRequest: "")
  let error = URLError(.cannotConnectToHost) as NSError
  check(failed.failure(for: target) == .port, "Lost the current refusal")
  check(!failed.takeRetry(for: target, error: error), "Retried a refused port")
  let load = BottegaTunnelLoad(request: URLRequest(url: target), outcomes: listener.outcomes)
  check(load.failure(for: target) == nil, "Reused the previous refusal")
  check(load.takeRetry(for: target, error: error), "Did not repair a missing local connection")
  check(!load.takeRetry(for: target, error: error), "Retried the same navigation twice")
  let other = URL(string: "http://t3lo.test:59998/")!
  check(failed.failure(for: other) == nil, "Reused another port's refusal")
  var form = URLRequest(url: target)
  form.httpMethod = "POST"
  let submit = BottegaTunnelLoad(request: form, outcomes: listener.outcomes)
  check(!submit.takeRetry(for: target, error: error), "Replayed a form submission")
}

// MARK: - Bottega HostSwap, AccessCache, Mux, Compression, and Persistent Asset Cache tests

do {
  let swap = T3HostSwap(from: "localhost", to: "t3lo.test")
  let untouched = Data("const x = 1; // no host here".utf8)
  check(swap.apply(untouched) == untouched, "No-match chunk should remain unchanged")
  let mixed = Data("localhost:1234 and http://localhost/a and localhost".utf8)
  let expected = Data("t3lo.test:1234 and http://t3lo.test/a and t3lo.test".utf8)
  check(swap.apply(mixed) == expected, "All localhost occurrences should be swapped")

  let cache = BottegaTunnelAccessCache()
  let now = 1_000_000.0
  cache.update(environmentId: "env-1", url: "ws://127.0.0.1:9/api/preview/tunnel", expiresAtMs: now + 60_000, muxSupported: true)
  check(cache.validEntry(for: "env-1", nowMs: now)?.muxSupported == true, "Access cache should return valid entry")
  check(cache.validEntry(for: "env-1", nowMs: now + 35_000) == nil, "Access cache should expire within 30s refresh margin")
  cache.invalidate(environmentId: "env-1")
  check(cache.validEntry(for: "env-1", nowMs: now) == nil, "Invalidated entry should be removed")
  check(cache.muxSupported(for: "env-1") == true, "Capability bit should remain known after ticket invalidation")
}

func deflateRawForTest(_ raw: Data) -> Data {
  var dst = Data(count: raw.count + 64)
  let written = raw.withUnsafeBytes { srcPtr in
    dst.withUnsafeMutableBytes { dstPtr in
      guard let s = srcPtr.bindMemory(to: UInt8.self).baseAddress,
        let d = dstPtr.bindMemory(to: UInt8.self).baseAddress
      else { return 0 }
      return compression_encode_buffer(d, raw.count + 64, s, raw.count, nil, COMPRESSION_ZLIB)
    }
  }
  check(written > 0, "Test raw deflate failed")
  return dst.prefix(written)
}

/// Mock RFC 6455 server speaking `/api/preview/tunnel/mux` binary framing (and optional legacy `/api/preview/tunnel`).
final class MockMuxTunnelServer: @unchecked Sendable {
  private let queue = DispatchQueue(label: "mock-mux-tunnel-server")
  private var listener: NWListener?
  private let lock = NSLock()
  private let refusePorts: Set<UInt16>
  private var artifactPorts: Set<UInt16>
  private let rejectMuxWith404: Bool
  private let handler: (UInt16, String) -> (body: Data, deflate: Bool)

  private var muxUpgradeCount = 0
  private var legacyUpgradeCount = 0
  private var muxUpgradeWaiters: [(minTotal: Int, semaphore: DispatchSemaphore)] = []
  private var activeMuxConnections: [ObjectIdentifier: NWConnection] = [:]
  private var blackholedConnections: Set<ObjectIdentifier> = []
  private var blackholeAllOpens = false
  private var stallNextMuxHandshakes = 0
  private var stalledConnections: [NWConnection] = []
  private var dropOnNextOpenConnections: Set<ObjectIdentifier> = []
  private var dropOnNextPingConnections: Set<ObjectIdentifier> = []
  private var receivedPingCount = 0
  private var openPorts: [UInt16] = []
  private var receivedWindows: [UInt32: UInt32] = [:]
  private var windowWaiters: [(minTotal: UInt32, semaphore: DispatchSemaphore)] = []
  private var seenRequests: [String] = []
  private var streamPorts: [UInt32: UInt16] = [:]

  init(
    refusePorts: Set<UInt16> = [],
    artifactPorts: Set<UInt16> = [],
    rejectMuxWith404: Bool = false,
    handler: @escaping (UInt16, String) -> (body: Data, deflate: Bool)
  ) {
    self.refusePorts = refusePorts
    self.artifactPorts = artifactPorts
    self.rejectMuxWith404 = rejectMuxWith404
    self.handler = handler
  }

  var muxUpgrades: Int { lock.withLock { muxUpgradeCount } }
  var legacyUpgrades: Int { lock.withLock { legacyUpgradeCount } }
  var pingCount: Int { lock.withLock { receivedPingCount } }
  var openedPorts: [UInt16] { lock.withLock { openPorts } }
  var windows: [UInt32: UInt32] { lock.withLock { receivedWindows } }
  var requests: [String] { lock.withLock { seenRequests } }

  func blackholeCurrentMuxConnections() {
    lock.withLock {
      for id in activeMuxConnections.keys {
        blackholedConnections.insert(id)
      }
    }
  }

  func setBlackholeAllOpens(_ enabled: Bool) {
    lock.withLock { blackholeAllOpens = enabled }
  }

  func setStallNextMuxHandshakes(_ count: Int) {
    lock.withLock { stallNextMuxHandshakes = count }
  }

  func dropNextOpenOnCurrentMuxConnections() {
    lock.withLock {
      for id in activeMuxConnections.keys {
        dropOnNextOpenConnections.insert(id)
      }
    }
  }

  func dropNextPingOnCurrentMuxConnections() {
    lock.withLock {
      for id in activeMuxConnections.keys {
        dropOnNextPingConnections.insert(id)
      }
    }
  }

  func waitForMuxUpgrades(atLeast minTotal: Int, timeout: TimeInterval = 5) -> Bool {
    let sem = DispatchSemaphore(value: 0)
    let alreadyMet: Bool = lock.withLock {
      if muxUpgradeCount >= minTotal { return true }
      muxUpgradeWaiters.append((minTotal, sem))
      return false
    }
    if alreadyMet { return true }
    return sem.wait(timeout: .now() + timeout) == .success
  }

  func revokeArtifactPort(_ port: UInt16) {
    lock.withLock { _ = artifactPorts.remove(port) }
  }

  func waitForWindowTotal(atLeast minTotal: UInt32, timeout: TimeInterval = 5) -> Bool {
    let sem = DispatchSemaphore(value: 0)
    let alreadyMet: Bool = lock.withLock {
      if receivedWindows.values.reduce(0, +) >= minTotal {
        return true
      }
      windowWaiters.append((minTotal, sem))
      return false
    }
    if alreadyMet { return true }
    return sem.wait(timeout: .now() + timeout) == .success
  }

  func start() -> UInt16 {
    let ready = DispatchSemaphore(value: 0)
    var boundPort: UInt16 = 0
    let params = NWParameters.tcp
    params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    let listener = try! NWListener(using: params)
    self.listener = listener
    listener.stateUpdateHandler = { state in
      if case .ready = state, let port = listener.port?.rawValue {
        boundPort = port
        ready.signal()
      }
    }
    listener.newConnectionHandler = { [weak self] conn in self?.serve(conn) }
    listener.start(queue: queue)
    check(ready.wait(timeout: .now() + 5) == .success, "MockMuxTunnelServer failed to bind")
    return boundPort
  }

  func stop() {
    listener?.cancel()
    let stalled = lock.withLock {
      let current = stalledConnections
      stalledConnections.removeAll()
      return current
    }
    for conn in stalled { conn.cancel() }
  }

  private func serve(_ conn: NWConnection) {
    conn.start(queue: queue)
    var buffer = Data()
    func readUpgrade() {
      conn.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, _, _ in
        guard let self, let data else { return }
        buffer.append(data)
        guard let range = buffer.range(of: Data("\r\n\r\n".utf8)) else { return readUpgrade() }
        let headerText = String(decoding: buffer[..<range.lowerBound], as: UTF8.self)
        let lines = headerText.components(separatedBy: "\r\n")
        let path = lines.first?.split(separator: " ").dropFirst().first.map(String.init) ?? ""
        let isMux = path.hasPrefix("/api/preview/tunnel/mux")
        if isMux && self.lock.withLock({
          if self.stallNextMuxHandshakes > 0 {
            self.stallNextMuxHandshakes -= 1
            self.stalledConnections.append(conn)
            return true
          }
          return false
        }) {
          // Intentionally keep the TCP socket open without sending HTTP 101.
          return
        }
        if isMux && self.rejectMuxWith404 {
          let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
          conn.send(content: Data(resp.utf8), completion: .contentProcessed { _ in conn.cancel() })
          return
        }
        let upgradeWaitersToSignal: [DispatchSemaphore] = self.lock.withLock {
          if isMux {
            self.muxUpgradeCount += 1
            self.activeMuxConnections[ObjectIdentifier(conn)] = conn
          } else {
            self.legacyUpgradeCount += 1
          }
          var ready: [DispatchSemaphore] = []
          self.muxUpgradeWaiters.removeAll { waiter in
            if self.muxUpgradeCount >= waiter.minTotal {
              ready.append(waiter.semaphore)
              return true
            }
            return false
          }
          return ready
        }
        for sem in upgradeWaitersToSignal { sem.signal() }
        let keyLine = lines.first { $0.lowercased().hasPrefix("sec-websocket-key:") } ?? ""
        let key = keyLine.split(separator: ":", maxSplits: 1).last?.trimmingCharacters(in: .whitespaces) ?? ""
        let acceptDigest = Insecure.SHA1.hash(data: Data((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8))
        let accept = Data(acceptDigest).base64EncodedString()
        let response = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(accept)\r\n\r\n"
        var remaining = Array(buffer[range.upperBound...])
        conn.send(content: Data(response.utf8), completion: .contentProcessed { [weak self] _ in
          self?.readFrames(conn, isMux: isMux, path: path, buffer: &remaining)
        })
      }
    }
    readUpgrade()
  }

  private func readFrames(_ conn: NWConnection, isMux: Bool, path: String, buffer: inout [UInt8]) {
    func parse() -> Bool {
      guard buffer.count >= 2 else { return false }
      let opcode = buffer[0] & 0x0f
      let masked = (buffer[1] & 0x80) != 0
      var length = Int(buffer[1] & 0x7f)
      var offset = 2
      if length == 126 {
        guard buffer.count >= 4 else { return false }
        length = Int(buffer[2]) << 8 | Int(buffer[3])
        offset = 4
      } else if length == 127 {
        guard buffer.count >= 10 else { return false }
        length = 0
        for byte in buffer[2..<10] { length = (length << 8) | Int(byte) }
        offset = 10
      }
      let maskBytes = masked ? 4 : 0
      guard buffer.count >= offset + maskBytes + length else { return false }
      var payload = Array(buffer[(offset + maskBytes)..<(offset + maskBytes + length)])
      if masked {
        let mask = Array(buffer[offset..<(offset + 4)])
        for i in 0..<payload.count { payload[i] ^= mask[i % 4] }
      }
      buffer.removeFirst(offset + maskBytes + length)
      if opcode == 0x2 {
        if isMux {
          handleMuxFrame(conn, frame: Data(payload))
        } else {
          let reqText = String(decoding: payload, as: UTF8.self)
          let portNum = URLComponents(string: "http://localhost" + path)?.queryItems?.first(where: { $0.name == "port" })?.value.flatMap(UInt16.init) ?? 0
          lock.withLock { seenRequests.append(reqText) }
          let reply = handler(portNum, reqText).body
          conn.send(content: Self.makeWsBinaryFrame(reply), completion: .contentProcessed { _ in
            conn.send(content: Data([0x88, 0x00]), completion: .contentProcessed { _ in conn.cancel() })
          })
        }
      }
      return true
    }

    while parse() {}
    var nextBuffer = buffer
    conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, _ in
      guard let self else { return }
      if let data, !data.isEmpty {
        nextBuffer.append(contentsOf: data)
        self.readFrames(conn, isMux: isMux, path: path, buffer: &nextBuffer)
      } else if isComplete {
        conn.cancel()
      }
    }
  }

  private func handleMuxFrame(_ conn: NWConnection, frame: Data) {
    guard frame.count >= 5 else { return }
    let type = frame[0]
    let streamId = (UInt32(frame[1]) << 24) | (UInt32(frame[2]) << 16) | (UInt32(frame[3]) << 8) | UInt32(frame[4])
    let payload = Data(frame.dropFirst(5))

    let connId = ObjectIdentifier(conn)
    if lock.withLock({ blackholedConnections.contains(connId) || (type == 0x01 && blackholeAllOpens) }) {
      if type == 0x08 {
        lock.withLock { receivedPingCount += 1 }
      }
      return
    }

    switch type {
    case 0x01: // OPEN
      if lock.withLock({ dropOnNextOpenConnections.remove(connId) != nil }) {
        conn.cancel()
        return
      }
      guard payload.count >= 2 else { return }
      let port = (UInt16(payload[0]) << 8) | UInt16(payload[1])
      lock.withLock { openPorts.append(port) }
      if refusePorts.contains(port) {
        let err = BottegaTunnelMuxClient.encodeFrame(type: 0x03, streamId: streamId, payload: Data([1]))
        conn.send(content: Self.makeWsBinaryFrame(err), completion: .idempotent)
      } else {
        streamPorts[streamId] = port
        let isArtifact = lock.withLock { artifactPorts.contains(port) }
        let flags: Data = isArtifact ? Data([0x01]) : Data()
        let ok = BottegaTunnelMuxClient.encodeFrame(type: 0x02, streamId: streamId, payload: flags)
        conn.send(content: Self.makeWsBinaryFrame(ok), completion: .idempotent)
      }
    case 0x04: // DATA
      let reqText = String(decoding: payload, as: UTF8.self)
      lock.withLock { seenRequests.append(reqText) }
      let port = streamPorts[streamId] ?? 0
      let (body, shouldDeflate) = handler(port, reqText)
      let chunkSize = 64 * 1024
      var offset = 0
      while offset < body.count {
        let end = min(offset + chunkSize, body.count)
        let slice = Data(body[offset..<end])
        if shouldDeflate {
          let compressed = deflateRawForTest(slice)
          var deflatedPayload = Data(capacity: 4 + compressed.count)
          let len = UInt32(slice.count)
          deflatedPayload.append(UInt8((len >> 24) & 0xff))
          deflatedPayload.append(UInt8((len >> 16) & 0xff))
          deflatedPayload.append(UInt8((len >> 8) & 0xff))
          deflatedPayload.append(UInt8(len & 0xff))
          deflatedPayload.append(compressed)
          let out = BottegaTunnelMuxClient.encodeFrame(type: 0x0a, streamId: streamId, payload: deflatedPayload)
          conn.send(content: Self.makeWsBinaryFrame(out), completion: .idempotent)
        } else {
          let out = BottegaTunnelMuxClient.encodeFrame(type: 0x04, streamId: streamId, payload: slice)
          conn.send(content: Self.makeWsBinaryFrame(out), completion: .idempotent)
        }
        offset = end
      }
      let eof = BottegaTunnelMuxClient.encodeFrame(type: 0x05, streamId: streamId, payload: Data())
      conn.send(content: Self.makeWsBinaryFrame(eof), completion: .idempotent)
    case 0x07: // WINDOW
      guard payload.count >= 4 else { return }
      let delta = (UInt32(payload[0]) << 24) | (UInt32(payload[1]) << 16) | (UInt32(payload[2]) << 8) | UInt32(payload[3])
      let toSignal: [DispatchSemaphore] = lock.withLock {
        receivedWindows[streamId, default: 0] += delta
        let total = receivedWindows.values.reduce(0, +)
        var ready: [DispatchSemaphore] = []
        windowWaiters.removeAll { waiter in
          if total >= waiter.minTotal {
            ready.append(waiter.semaphore)
            return true
          }
          return false
        }
        return ready
      }
      for sem in toSignal { sem.signal() }
    case 0x08: // PING
      lock.withLock { receivedPingCount += 1 }
      if lock.withLock({ dropOnNextPingConnections.remove(connId) != nil }) {
        conn.cancel()
        return
      }
      let pong = BottegaTunnelMuxClient.encodeFrame(type: 0x09, streamId: 0, payload: payload)
      conn.send(content: Self.makeWsBinaryFrame(pong), completion: .idempotent)
    default:
      break
    }
  }

  private static func makeWsBinaryFrame(_ payload: Data) -> Data {
    var frame = Data([0x82])
    if payload.count < 126 {
      frame.append(UInt8(payload.count))
    } else if payload.count <= 0xffff {
      frame.append(126)
      frame.append(UInt8((payload.count >> 8) & 0xff))
      frame.append(UInt8(payload.count & 0xff))
    } else {
      frame.append(127)
      for shift in stride(from: 56, through: 0, by: -8) {
        frame.append(UInt8((payload.count >> shift) & 0xff))
      }
    }
    frame.append(payload)
    return frame
  }
}

// End-to-end Mux + raw-deflate + WINDOW refill + verified Open Artifact disk cache security tests.
do {
  let cacheDir = FileManager.default.temporaryDirectory.appendingPathComponent("bottega-asset-cache-\(UUID().uuidString)")
  defer { try? FileManager.default.removeItem(at: cacheDir) }
  let writerCache = BottegaTunnelAssetCache(directory: cacheDir)
  let muxClient = BottegaTunnelMuxClient()
  defer { muxClient.stop() }

  let largeJsBody = String(repeating: "const host = \"localhost\";\n", count: 6000) // ~156 KiB -> tests deflate + WINDOW refill!
  let realDigest = BottegaTunnelAssetCache.sha256Hex(Data(largeJsBody.utf8))
  let spoofedDigest = String(repeating: "b", count: 64)
  let bottegaAssetPath = "/_open-artifacts/editors/design/assets/bottega-design-\(realDigest).js"
  let legacyBottegaAssetPath = "/_open-artifact/editors/design/assets/bottega-design-\(realDigest).js"
  let spoofedBottegaPath = "/_open-artifacts/editors/design/assets/bottega-design-\(spoofedDigest).js"
  let viteAssetPath = "/_open-artifacts/shell/assets/index-DvyopLlo.js"
  let legacyViteAssetPath = "/_open-artifact/shell/assets/index-Czdbo5B2.js"
  let unrelatedAssetPath = "/_open-artifacts/shell/assets/from-other-service-12345678.js"
  check(BottegaTunnelAssetCache.isCacheableAssetPath(bottegaAssetPath), "Plural /_open-artifacts/ editor path should be cacheable")
  check(BottegaTunnelAssetCache.isCacheableAssetPath(legacyBottegaAssetPath), "Legacy /_open-artifact/ editor path should remain cacheable")
  check(BottegaTunnelAssetCache.isCacheableAssetPath(viteAssetPath), "Plural /_open-artifacts/ shell path should be cacheable")
  check(BottegaTunnelAssetCache.isCacheableAssetPath(legacyViteAssetPath), "Legacy /_open-artifact/ shell path should remain cacheable")
  check(BottegaTunnelAssetCache.contentHashedBottegaDigest(bottegaAssetPath) == realDigest, "Plural /_open-artifacts/ bundle digest should extract cleanly")
  check(BottegaTunnelAssetCache.contentHashedBottegaDigest(legacyBottegaAssetPath) == realDigest, "Legacy /_open-artifact/ bundle digest should extract cleanly")
  let viteJsBody = "export const shellHost = 'localhost';\n"
  let unrelatedBody = "console.log('unrelated dev server');\n"

  // Ports 57077, 49444, and 61234 are verified Open Artifact services; port 3000 is an unrelated dev server.
  let server = MockMuxTunnelServer(
    refusePorts: [59998],
    artifactPorts: [57077, 49444, 61234]
  ) { port, req in
    if req.hasPrefix("GET /a/art_123 ") {
      let html = "<!doctype html><script src=\"\(viteAssetPath)\"></script>"
      return (Data("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(html.utf8.count)\r\nConnection: close\r\n\r\n\(html)".utf8), false)
    }
    if req.hasPrefix("GET \(viteAssetPath) ") {
      return (Data("HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nSet-Cookie: leaked=1\r\nCache-Control: public, max-age=31536000, immutable\r\nContent-Length: \(viteJsBody.utf8.count)\r\nConnection: close\r\n\r\n\(viteJsBody)".utf8), true)
    }
    if req.hasPrefix("GET \(bottegaAssetPath) ") {
      // Type-server sends `cache-control: no-store`; SHA-256 of pre-swap bytes matches filename digest so it MUST cache (with Set-Cookie stripped).
      return (Data("HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nSet-Cookie: evil=1\r\ncache-control: no-store\r\nContent-Length: \(largeJsBody.utf8.count)\r\nConnection: close\r\n\r\n\(largeJsBody)".utf8), true)
    }
    if req.hasPrefix("GET \(spoofedBottegaPath) ") {
      // Body does NOT match filename digest -> must NOT be stored!
      return (Data("HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\ncache-control: no-store\r\nContent-Length: \(viteJsBody.utf8.count)\r\nConnection: close\r\n\r\n\(viteJsBody)".utf8), false)
    }
    if req.hasPrefix("GET \(unrelatedAssetPath) ") {
      return (Data("HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nCache-Control: public, max-age=31536000, immutable\r\nContent-Length: \(unrelatedBody.utf8.count)\r\nConnection: close\r\n\r\n\(unrelatedBody)".utf8), false)
    }
    let body = "{\"port\":\(port)}"
    return (Data("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  let tunnelPort = server.start()
  defer { server.stop() }

  let envId = "test-env-mux"
  BottegaTunnelAccessCache.shared.update(
    environmentId: envId,
    url: "ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel",
    expiresAtMs: Date().timeIntervalSince1970 * 1000 + 300_000,
    muxSupported: true
  )
  defer { BottegaTunnelAccessCache.shared.invalidate(environmentId: envId) }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  var jsAccessAskCount = 0
  let listener = T3SocksListener(
    environmentId: envId,
    muxClient: muxClient,
    assetCache: writerCache
  ) { completion in
    jsAccessAskCount += 1
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Mux test listener failed to bind")

  // 1. HTML entry on verified Open Artifact port 57077 rewrites Connection: close and registers artifact port.
  let htmlRes = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /a/art_123 HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: keep-alive\r\n\r\n"
  )
  check(htmlRes.socksStatus == 0 && htmlRes.response.contains(viteAssetPath), "HTML entry over mux failed")
  check(server.requests.last?.contains("Connection: close") == true, "HTML entry should inject Connection: close")

  // 2. First fetch of immutable Vite asset + 156 KiB deflated Bottega SHA-256 bundle + forged-digest bundle.
  let viteRes = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET \(viteAssetPath) HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(viteRes.response.contains("export const shellHost = 't3lo.test';"), "Deflated Vite asset was not inflated + host-swapped")

  let bottegaRes = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 49444,
    httpRequest: "GET \(bottegaAssetPath) HTTP/1.1\r\nHost: t3lo.test:49444\r\nConnection: close\r\n\r\n"
  )
  check(bottegaRes.response.contains("const host = \"t3lo.test\";"), "Deflated 156 KiB Bottega bundle was not inflated + host-swapped")
  check(bottegaRes.response.utf8.count >= largeJsBody.utf8.count, "Truncated 156 KiB Bottega bundle: \(bottegaRes.response.utf8.count)")

  let spoofedRes = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 49444,
    httpRequest: "GET \(spoofedBottegaPath) HTTP/1.1\r\nHost: t3lo.test:49444\r\nConnection: close\r\n\r\n"
  )
  check(spoofedRes.socksStatus == 0, "Spoofed asset response should still stream live")

  // Unrelated loopback service on port 3000 must NEVER populate the Open Artifact asset cache.
  let unrelatedRes = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 3000,
    httpRequest: "GET \(unrelatedAssetPath) HTTP/1.1\r\nHost: t3lo.test:3000\r\nConnection: close\r\n\r\n"
  )
  check(unrelatedRes.response.contains("unrelated dev server"), "Unrelated port should still proxy normally")

  // Verify single mux WS, 0 JS access round-trips, and deterministic WINDOW refill delivery (no sleep).
  check(server.muxUpgrades == 1, "Expected exactly 1 mux WS upgrade across multiple ports, got \(server.muxUpgrades)")
  check(jsAccessAskCount == 0, "Expected 0 JS access round-trips with warm native access cache, got \(jsAccessAskCount)")
  check(
    server.waitForWindowTotal(atLeast: 128 * 1024),
    "Expected deterministic WINDOW refill >= 128 KiB, got \(server.windows)"
  )

  // Flush async disk writes and mount a FRESH cold cache instance (empty memoryHits) to prove disk persistence!
  writerCache.flushPendingWrites()
  let coldDiskCache = BottegaTunnelAssetCache(directory: cacheDir)
  check(coldDiskCache.lookup(environmentId: envId, path: spoofedBottegaPath) == nil, "Forged SHA-256 bundle must NOT be persisted")
  check(coldDiskCache.lookup(environmentId: envId, path: unrelatedAssetPath) == nil, "Unrelated non-artifact service must NOT write to disk cache")

  let coldReady = DispatchSemaphore(value: 0)
  var coldSocksPort: UInt16 = 0
  let coldListener = T3SocksListener(
    environmentId: envId,
    muxClient: muxClient,
    assetCache: coldDiskCache
  ) { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  coldListener.start(onReady: { port in
    coldSocksPort = port
    coldReady.signal()
  })
  defer { coldListener.stop() }
  check(coldReady.wait(timeout: .now() + 5) == .success, "Cold-cache test listener failed to bind")

  // 3. Port-agnostic cold-disk cache HIT on a brand new live-verified Open Artifact port 61234!
  let requestsBeforeCacheHit = server.requests.count

  let cachedVite = runSocksHttp(
    socksPort: coldSocksPort,
    host: "t3lo.test",
    destPort: 61234,
    httpRequest: "GET \(viteAssetPath) HTTP/1.1\r\nHost: t3lo.test:61234\r\nConnection: close\r\n\r\n"
  )
  check(cachedVite.response.contains("export const shellHost = 't3lo.test';"), "Cold-disk cached Vite asset mismatch")
  check(!cachedVite.response.lowercased().contains("set-cookie:"), "Cached response must strip Set-Cookie headers")

  let cachedBottega = runSocksHttp(
    socksPort: coldSocksPort,
    host: "t3lo.test",
    destPort: 61234,
    httpRequest: "GET \(bottegaAssetPath) HTTP/1.1\r\nHost: t3lo.test:61234\r\nConnection: close\r\n\r\n"
  )
  check(cachedBottega.response.contains("const host = \"t3lo.test\";"), "Cold-disk cached Bottega bundle mismatch")
  check(cachedBottega.response.contains("immutable"), "Cached Bottega bundle should carry immutable Cache-Control")
  check(!cachedBottega.response.lowercased().contains("set-cookie:"), "Cached Bottega bundle must strip Set-Cookie headers")
  check(server.requests.count == requestsBeforeCacheHit, "Expected 0 upstream HTTP requests on live-verified cold-disk cache hits, saw \(server.requests.count - requestsBeforeCacheHit)")

  // Revoke port 61234's live Open Artifact status (simulating daemon exit + port reuse by another service):
  // the very next request MUST NOT serve from disk cache and MUST NOT rewrite Connection: close!
  server.revokeArtifactPort(61234)
  let requestsBeforeRevoked = server.requests.count
  let revokedRead = runSocksHttp(
    socksPort: coldSocksPort,
    host: "t3lo.test",
    destPort: 61234,
    httpRequest: "GET \(viteAssetPath) HTTP/1.1\r\nHost: t3lo.test:61234\r\nConnection: keep-alive\r\n\r\n"
  )
  check(revokedRead.socksStatus == 0, "Revoked port read failed")
  check(server.requests.count == requestsBeforeRevoked + 1, "Port that lost live Open Artifact status must bypass disk cache and hit upstream")
  check(server.requests.last?.contains("Connection: keep-alive") == true, "Non-artifact port must not rewrite Connection header")

  // Overflow-safe Content-Length check (F12): Int.max Content-Length must abort tee without crashing.
  let overflowTee = BottegaAssetResponseTee(
    cache: coldDiskCache,
    environmentId: envId,
    path: "/_open-artifacts/shell/assets/overflow-12345678.js"
  )
  overflowTee.appendRaw(Data("HTTP/1.1 200 OK\r\nCache-Control: immutable\r\nContent-Length: \(Int.max)\r\n\r\nhello".utf8))
  check(coldDiskCache.lookup(environmentId: envId, path: "/_open-artifacts/shell/assets/overflow-12345678.js") == nil, "Oversized Content-Length must never cache or crash")

  // 4. Non-cacheable API request on verified artifact port 57077 still hits upstream.
  let requestsBeforeApi = server.requests.count
  let apiRes = runSocksHttp(
    socksPort: coldSocksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /api/open-artifact.artifacts.boot HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(apiRes.response.contains("\"port\":57077"), "Non-cacheable API request should hit upstream")
  check(server.requests.count == requestsBeforeApi + 1, "Non-cacheable API request must forward HTTP request upstream")

  // 5. Refused port over mux returns SOCKS5 failure 1 and classifies .port.
  let refusedRes = runSocksHttp(socksPort: coldSocksPort, host: "t3lo.test", destPort: 59998, httpRequest: "")
  check(refusedRes.socksStatus == 1, "Expected SOCKS5 status 1 for mux OPEN_ERR portRefused, got \(refusedRes.socksStatus)")
  check(coldListener.outcomes.latest(for: URL(string: "http://t3lo.test:59998/"))?.failure == .port, "Expected .port failure for mux OPEN_ERR")
}

// 6. Verify 404 on `/api/preview/tunnel/mux` transparently falls back to legacy `/api/preview/tunnel`.
do {
  let muxClient = BottegaTunnelMuxClient()
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer(rejectMuxWith404: true) { _, _ in
    let body = "legacy-ok"
    return (Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(muxClient: muxClient) { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Fallback test listener failed to bind")

  let res = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /ping HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(res.socksStatus == 0 && res.response.contains("legacy-ok"), "Mux 404 should transparently fall back to legacy tunnel")
  check(server.legacyUpgrades == 1, "Expected 1 legacy fallback WebSocket upgrade, got \(server.legacyUpgrades)")
}

// 7. Verify a dead pre-existing mux socket transparently reconnects ONCE even when access was not from cache (`fromCache == false`).
do {
  let muxClient = BottegaTunnelMuxClient()
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer { _, _ in
    let body = "reconnected-ok"
    return (Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(environmentId: "test-env-stale-drop", muxClient: muxClient) { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Stale-drop test listener failed to bind")

  let first = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /one HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(first.socksStatus == 0 && first.response.contains("reconnected-ok"), "Initial mux request failed")
  check(server.muxUpgrades == 1, "Expected 1 initial mux upgrade, got \(server.muxUpgrades)")

  // Simulate the remote/NAT killing the idle mux connection right when the next OPEN arrives.
  server.dropNextOpenOnCurrentMuxConnections()
  let second = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /two HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(second.socksStatus == 0 && second.response.contains("reconnected-ok"), "Stale mux drop should transparently reconnect even when fromCache == false (status=\(second.socksStatus))")
  check(server.muxUpgrades == 2, "Expected 2 mux upgrades after stale reconnect, got \(server.muxUpgrades)")
}

// 8. Verify a half-open (blackholed) mux socket times out on OPEN, tears down, and reconnects once (and shares one retry budget with cached access).
do {
  let muxClient = BottegaTunnelMuxClient(connectTimeout: 2, openTimeout: 0.25, pingInterval: 0, pingTimeout: 0.2)
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer { _, _ in
    let body = "timeout-recovered-ok"
    return (Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  let tunnelPort = server.start()
  defer { server.stop() }

  let envId = "test-env-stale-timeout"
  let baseUrl = "ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel"
  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(environmentId: envId, muxClient: muxClient) { completion in
    completion(baseUrl)
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Stale-timeout test listener failed to bind")

  let first = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /one HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(first.socksStatus == 0 && first.response.contains("timeout-recovered-ok"), "Initial request failed")

  // Blackhole the active connection so OPEN writes succeed locally but OPEN_OK never arrives.
  server.blackholeCurrentMuxConnections()
  let second = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /two HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(second.socksStatus == 0 && second.response.contains("timeout-recovered-ok"), "Half-open mux socket should recover after openTimeout (status=\(second.socksStatus))")
  check(server.muxUpgrades == 2, "Expected 2 mux upgrades after half-open timeout recovery, got \(server.muxUpgrades)")

  // With cached access AND a blackholed replacement socket, mux + SOCKS share a single retry budget (1 replacement upgrade, not 2).
  BottegaTunnelAccessCache.shared.update(
    environmentId: envId,
    url: baseUrl,
    expiresAtMs: Date().timeIntervalSince1970 * 1000 + 300_000,
    muxSupported: true
  )
  defer { BottegaTunnelAccessCache.shared.invalidate(environmentId: envId) }
  server.setBlackholeAllOpens(true)
  let third = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /three HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(third.socksStatus == 1, "Expected SOCKS5 failure when replacement mux socket also blackholes")
  check(server.muxUpgrades == 3, "Cached stale retry must share one retry budget (expected 3 total upgrades, got \(server.muxUpgrades))")
}

// 9. Verify handleForeground probes a dead mux socket (both pingTimeout and immediate close-on-PING) and proactively reconnects.
do {
  let muxClient = BottegaTunnelMuxClient(connectTimeout: 2, openTimeout: 2, pingInterval: 0, pingTimeout: 0.2)
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer { _, _ in
    let body = "foreground-ok"
    return (Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  let tunnelPort = server.start()
  defer { server.stop() }

  let baseUrl = "ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel"
  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(environmentId: "test-env-fg-probe", muxClient: muxClient) { completion in
    completion(baseUrl)
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Foreground probe listener failed to bind")

  let first = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /one HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(first.socksStatus == 0 && first.response.contains("foreground-ok"), "Initial foreground probe request failed")

  // 9a: blackholed socket triggers pingTimeout -> proactive reconnect.
  server.blackholeCurrentMuxConnections()
  muxClient.handleForeground(baseUrl: baseUrl)
  check(server.waitForMuxUpgrades(atLeast: 2, timeout: 3), "handleForeground should probe blackholed mux socket and proactively reconnect")
  check(server.pingCount >= 1, "Expected foreground liveness PING to be sent, got \(server.pingCount)")

  let second = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /two HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(second.socksStatus == 0 && second.response.contains("foreground-ok"), "Request after foreground ping-timeout reconnect failed")
  check(server.muxUpgrades == 2, "Expected reused healthy reconnected mux socket, got \(server.muxUpgrades)")

  // 9b: peer closes immediately on PING (receiveLoop fails before pingTimeout) -> proactive reconnect still fires.
  server.dropNextPingOnCurrentMuxConnections()
  muxClient.handleForeground(baseUrl: baseUrl)
  check(server.waitForMuxUpgrades(atLeast: 3, timeout: 3), "handleForeground should proactively reconnect when peer closes on PING")

  let third = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /three HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(third.socksStatus == 0 && third.response.contains("foreground-ok"), "Request after close-on-PING foreground reconnect failed")
  check(server.muxUpgrades == 3, "Expected reused socket after close-on-PING foreground reconnect, got \(server.muxUpgrades)")
}

// 10. Verify a stalled WebSocket upgrade times out cleanly and the next request recovers, and a fresh blackholed OPEN does not loop.
do {
  let muxClient = BottegaTunnelMuxClient(connectTimeout: 0.25, openTimeout: 0.25, pingInterval: 0, pingTimeout: 0.2)
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer { _, _ in
    let body = "post-stall-ok"
    return (Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8), false)
  }
  server.setStallNextMuxHandshakes(1)
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(environmentId: "test-env-stall-handshake", muxClient: muxClient) { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Stall-handshake test listener failed to bind")

  let stalled = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 57077, httpRequest: "")
  check(stalled.socksStatus == 1, "Stalled WebSocket upgrade should fail cleanly after connectTimeout")
  check(listener.outcomes.latest(for: URL(string: "http://t3lo.test:57077/"))?.failure == .environment, "Expected .environment failure on stalled WebSocket upgrade")

  let recovered = runSocksHttp(
    socksPort: socksPort,
    host: "t3lo.test",
    destPort: 57077,
    httpRequest: "GET /after-stall HTTP/1.1\r\nHost: t3lo.test:57077\r\nConnection: close\r\n\r\n"
  )
  check(recovered.socksStatus == 0 && recovered.response.contains("post-stall-ok"), "Next request after stalled WebSocket upgrade must recover cleanly")
  check(server.muxUpgrades == 1, "Expected 1 completed mux upgrade after stalled handshake, got \(server.muxUpgrades)")
}

do {
  let muxClient = BottegaTunnelMuxClient(connectTimeout: 2, openTimeout: 0.25, pingInterval: 0, pingTimeout: 0.2)
  defer { muxClient.stop() }
  let server = MockMuxTunnelServer { _, _ in
    return (Data(), false)
  }
  server.setBlackholeAllOpens(true)
  let tunnelPort = server.start()
  defer { server.stop() }

  let socksReady = DispatchSemaphore(value: 0)
  var socksPort: UInt16 = 0
  let listener = T3SocksListener(environmentId: "test-env-fresh-timeout", muxClient: muxClient) { completion in
    completion("ws://127.0.0.1:\(tunnelPort)/api/preview/tunnel")
  }
  listener.start(onReady: { port in
    socksPort = port
    socksReady.signal()
  })
  defer { listener.stop() }
  check(socksReady.wait(timeout: .now() + 5) == .success, "Fresh-timeout test listener failed to bind")

  let res = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 57077, httpRequest: "")
  check(res.socksStatus == 1, "Expected SOCKS5 failure 1 when fresh mux open times out, got \(res.socksStatus)")
  check(listener.outcomes.latest(for: URL(string: "http://t3lo.test:57077/"))?.failure == .environment, "Expected .environment failure on fresh mux open timeout")
  check(server.muxUpgrades == 1, "Fresh mux open timeout must NOT retry in a loop (upgrades=\(server.muxUpgrades))")
}

print("preview-tunnel iOS tests passed")
