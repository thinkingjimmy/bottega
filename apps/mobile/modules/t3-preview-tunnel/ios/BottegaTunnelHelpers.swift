// [INPUT]: WebSocket tunnel URLs and WKWebView user content controllers for the iOS preview tunnel.
// [OUTPUT]: Direct WebSocket open notification without an extra ping/pong RTT, and a randomUUID fallback on the stand-in host.
// [POS]: Bottega helpers called from the inherited iOS preview tunnel SOCKS5 listener and webview.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

/// Opens `/api/preview/tunnel` WebSockets and notifies as soon as the HTTP 101 upgrade completes,
/// avoiding an extra ping/pong round-trip on every tunneled TCP connection.
final class BottegaTunnelWebSocketSession: NSObject, URLSessionWebSocketDelegate, @unchecked Sendable {
  static let shared = BottegaTunnelWebSocketSession()

  private let lock = NSLock()
  private var pending: [ObjectIdentifier: (Error?) -> Void] = [:]
  private lazy var session = URLSession(
    configuration: .default,
    delegate: self,
    delegateQueue: nil
  )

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
