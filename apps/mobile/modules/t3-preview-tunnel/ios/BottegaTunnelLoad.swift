// [INPUT]: Main-frame navigation, WebKit connection error, and SOCKS outcomes by port.
// [OUTPUT]: A fresh failure or one safe retry that stays with the live page across handoffs.
// [POS]: Keeps iOS preview recovery independent of cumulative tunnel diagnostics.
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

/// The host view changes on maximize. Keep the navigation and pending retry on the page itself.
@MainActor
final class BottegaTunnelPage: WKWebView {
  private var initialNavigation: WKNavigation?
  private(set) var currentLoad: BottegaTunnelLoad?
  var onRecoveryError: ((Error) -> Void)?

  func loadInitial(_ target: URL) {
    currentLoad = nil
    initialNavigation = load(URLRequest(url: target))
  }

  func track(_ action: WKNavigationAction, outcomes: BottegaTunnelOutcomes?) {
    guard action.targetFrame?.isMainFrame == true else { return }
    currentLoad = BottegaTunnelLoad(request: action.request, outcomes: outcomes)
  }

  func committed() {
    initialNavigation = nil
    currentLoad = nil
  }

  func recover(
    _ navigation: WKNavigation?, target: URL?, error: NSError,
    rebind: (@escaping (UInt16?) -> Void) -> Void
  ) -> Bool {
    guard let navigation, navigation === initialNavigation, let target, let currentLoad,
      currentLoad.takeRetry(for: target, error: error)
    else { return false }
    initialNavigation = nil
    rebind { [weak self] port in
      guard let self, self.currentLoad === currentLoad else { return }
      guard port != nil else {
        self.onRecoveryError?(error)
        return
      }
      self.load(URLRequest(url: target))
    }
    return true
  }
}
