// [INPUT]: T3SocksListener and BottegaTunnelWebSocketSession compiled against a local loopback WebSocket server.
// [OUTPUT]: Verifies WebSocket open handling without an extra ping/pong RTT, host rewriting, and refusal classification.
// [POS]: Native Swift test suite for the iOS preview tunnel SOCKS5 proxy.
// [PROTOCOL]: Update this header when making changes.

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

  let result = runSocksHttp(socksPort: socksPort, host: "t3lo.test", destPort: 59999, httpRequest: "")
  check(result.socksStatus == 1, "Expected SOCKS5 general failure 1 on refused port, got \(result.socksStatus)")
  check(listener.lastFailure == .port, "Expected .port failure classification, got \(String(describing: listener.lastFailure))")
}

print("preview-tunnel iOS tests passed")
