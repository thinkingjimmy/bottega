// [INPUT]: Tunnel URLs, access credentials, HTTP traffic, main-frame requests, and connection outcomes by port.
// [OUTPUT]: WebSocket sessions, access caching, host rewriting, page scripts, and per-load failure and retry decisions.
// [POS]: Bottega helpers called from the inherited iOS preview tunnel SOCKS5 listener and webview.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

/// Identity distinguishes consecutive attempts even when both fail on the same port.
final class BottegaTunnelOutcome {
  let port: UInt16
  let failure: T3TunnelFailure?

  init(port: UInt16, failure: T3TunnelFailure?) {
    self.port = port
    self.failure = failure
  }
}

/// Tabs share one listener. Traffic on another port must not erase a refusal.
final class BottegaTunnelOutcomes {
  private let lock = NSLock()
  private var byPort: [UInt16: BottegaTunnelOutcome] = [:]

  func record(_ outcome: BottegaTunnelOutcome) {
    lock.withLock { byPort[outcome.port] = outcome }
  }

  func latest(for url: URL?) -> BottegaTunnelOutcome? {
    guard let url, url.host == T3Loopback.standInHost,
      let port = UInt16(exactly: url.port ?? (url.scheme == "https" ? 443 : 80))
    else { return nil }
    return lock.withLock { byPort[port] }
  }
}

final class BottegaTunnelLoad {
  private let outcomes: BottegaTunnelOutcomes?
  private let previous: BottegaTunnelOutcome?
  private let target: URL?
  private var canRetry: Bool

  init(request: URLRequest, outcomes: BottegaTunnelOutcomes?) {
    self.outcomes = outcomes
    target = request.url
    previous = outcomes?.latest(for: request.url)
    canRetry = request.httpMethod == "GET" && request.url?.host == T3Loopback.standInHost
  }

  private var outcome: BottegaTunnelOutcome? {
    let latest = outcomes?.latest(for: target)
    return latest === previous ? nil : latest
  }

  func failure(for url: URL?) -> T3TunnelFailure? {
    url == target ? outcome?.failure : nil
  }

  func takeRetry(for url: URL, error: NSError) -> Bool {
    guard canRetry, url == target, error.domain == NSURLErrorDomain,
      error.code == NSURLErrorCannotConnectToHost, outcome == nil
    else { return false }
    canRetry = false
    return true
  }
}

/// Opens `/api/preview/tunnel` and `/api/preview/tunnel/mux` WebSockets with raised per-host
/// concurrency (32 instead of iOS's default 4) and notifies as soon as the HTTP 101 upgrade
/// completes, avoiding an extra ping/pong round-trip on every tunneled connection.
final class BottegaTunnelWebSocketSession: NSObject, URLSessionWebSocketDelegate, @unchecked Sendable {
  static let shared = BottegaTunnelWebSocketSession()

  private let lock = NSLock()
  private var pending: [ObjectIdentifier: (Error?) -> Void] = [:]
  private lazy var session: URLSession = {
    let configuration = URLSessionConfiguration.default
    configuration.httpMaximumConnectionsPerHost = 32
    return URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
  }()

  func open(
    url: URL,
    timeoutInterval: TimeInterval,
    onOpen: @escaping (Error?) -> Void
  ) -> URLSessionWebSocketTask {
    let task = session.webSocketTask(with: URLRequest(url: url, timeoutInterval: timeoutInterval))
    task.maximumMessageSize = 16 * 1024 * 1024
    lock.withLock { pending[ObjectIdentifier(task)] = onOpen }
    task.resume()
    return task
  }

  func close(_ task: URLSessionWebSocketTask) {
    lock.withLock { _ = pending.removeValue(forKey: ObjectIdentifier(task)) }
    task.cancel(with: .normalClosure, reason: nil)
  }

  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didOpenWithProtocol protocol: String?
  ) {
    let callback = lock.withLock { pending.removeValue(forKey: ObjectIdentifier(webSocketTask)) }
    callback?(nil)
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    didCompleteWithError error: Error?
  ) {
    let callback = lock.withLock { pending.removeValue(forKey: ObjectIdentifier(task)) }
    callback?(error ?? URLError(.networkConnectionLost))
  }
}

/// Caches each environment's ticketed tunnel URL, expiry, and mux capability in native so
/// SOCKS5 connections avoid a per-socket Main-Thread -> JS Bridge -> Effect round-trip.
final class BottegaTunnelAccessCache: @unchecked Sendable {
  struct Entry {
    let url: String
    let expiresAtMs: Double
    let muxSupported: Bool
  }

  static let shared = BottegaTunnelAccessCache()
  private static let refreshMarginMs: Double = 30_000

  private let lock = NSLock()
  private var entries: [String: Entry] = [:]
  private var muxCapabilities: [String: Bool] = [:]

  func update(environmentId: String, url: String?, expiresAtMs: Double, muxSupported: Bool) {
    lock.withLock {
      muxCapabilities[environmentId] = muxSupported
      if let url, !url.isEmpty, expiresAtMs > 0 {
        entries[environmentId] = Entry(
          url: url,
          expiresAtMs: expiresAtMs,
          muxSupported: muxSupported
        )
      } else {
        entries.removeValue(forKey: environmentId)
      }
    }
  }

  func validEntry(for environmentId: String, nowMs: Double = Date().timeIntervalSince1970 * 1000) -> Entry? {
    lock.withLock {
      guard let entry = entries[environmentId],
        entry.expiresAtMs - nowMs > Self.refreshMarginMs
      else {
        return nil
      }
      return entry
    }
  }

  func muxSupported(for environmentId: String) -> Bool? {
    lock.withLock { muxCapabilities[environmentId] }
  }

  func invalidate(environmentId: String) {
    lock.withLock { _ = entries.removeValue(forKey: environmentId) }
  }
}

/// Fast C `memmem`-backed equal-length byte replacement that avoids allocating or copying chunks
/// that contain no match (the common case for JS/CSS/WASM/font/image payloads).
enum BottegaHostSwap {
  static func apply(_ data: Data, from: [UInt8], to: [UInt8]) -> Data {
    guard !from.isEmpty, from.count == to.count, data.count >= from.count else { return data }
    let firstOffset: Int? = data.withUnsafeBytes { rawBuffer in
      guard let base = rawBuffer.baseAddress else { return nil }
      return from.withUnsafeBytes { needleBuffer in
        guard let needle = needleBuffer.baseAddress,
          let found = memmem(base, rawBuffer.count, needle, needleBuffer.count)
        else {
          return nil
        }
        return base.distance(to: found)
      }
    }
    guard var offset = firstOffset else { return data }

    var copy = data
    let length = from.count
    copy.withUnsafeMutableBytes { mutableBuffer in
      guard let base = mutableBuffer.baseAddress else { return }
      let total = mutableBuffer.count
      from.withUnsafeBytes { needleBuffer in
        guard let needle = needleBuffer.baseAddress else { return }
        to.withUnsafeBytes { replacementBuffer in
          guard let replacement = replacementBuffer.baseAddress else { return }
          while offset + length <= total {
            memcpy(base.advanced(by: offset), replacement, length)
            let nextStart = offset + length
            if nextStart + length > total { break }
            guard let found = memmem(
              base.advanced(by: nextStart),
              total - nextStart,
              needle,
              length
            ) else {
              break
            }
            offset = base.distance(to: found)
          }
        }
      }
    }
    return copy
  }
}

/// Restores `crypto.randomUUID()` on the non-secure `t3lo.test` stand-in host so localhost apps
/// that rely on loopback being a secure context work identically to Desktop and Android.
enum BottegaTunnelUserScripts {
  private static let randomUuidSource = """
    (() => {
      const host = location.hostname.toLowerCase();
      if (host !== "\(T3Loopback.standInHost)" && !host.endsWith(".\(T3Loopback.standInHost)")) return;
      const c = globalThis.crypto;
      if (!c || typeof c.randomUUID === "function" || typeof c.getRandomValues !== "function") return;
      Object.defineProperty(c, "randomUUID", {
        configurable: true,
        writable: true,
        value() {
          const b = c.getRandomValues(new Uint8Array(16));
          b[6] = (b[6] & 0x0f) | 0x40;
          b[8] = (b[8] & 0x3f) | 0x80;
          const h = Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
          return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
        },
      });
    })();
    """

  @MainActor
  static func install(on controller: WKUserContentController) {
    controller.addUserScript(
      WKUserScript(
        source: randomUuidSource,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: false
      )
    )
  }
}
