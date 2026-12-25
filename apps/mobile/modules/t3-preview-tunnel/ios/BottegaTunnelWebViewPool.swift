// [INPUT]: WebKit navigations, proxy restarts, session keys, and view lifecycle events.
// [OUTPUT]: Pooled editors that preserve pending retries across handoffs, bounded parking, and verified early presentation.
// [POS]: Encapsulates pooling, batched prop deferral, and reparenting lifecycle so inherited T3TunnelWebView.swift stays minimal.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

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

#if canImport(UIKit)
import UIKit

@MainActor
final class BottegaTunnelWebViewPool: NSObject, WKNavigationDelegate {
  struct AcquiredWebView {
    let webView: BottegaTunnelPage
    let propUrl: String?
    let requestedUrl: URL?
    let failedUrl: URL?
  }

  private final class Entry {
    let environmentId: String
    let webView: BottegaTunnelPage
    var propUrl: String?
    var requestedUrl: URL?
    var failedUrl: URL?
    weak var owner: T3TunnelWebView?
    weak var waitingHost: T3TunnelWebView?
    var releaseWorkItem: DispatchWorkItem?

    init(
      environmentId: String,
      webView: BottegaTunnelPage,
      propUrl: String?,
      requestedUrl: URL?,
      failedUrl: URL?,
      owner: T3TunnelWebView
    ) {
      self.environmentId = environmentId
      self.webView = webView
      self.propUrl = propUrl
      self.requestedUrl = requestedUrl
      self.failedUrl = failedUrl
      self.owner = owner
    }
  }

  static let shared = BottegaTunnelWebViewPool()
  private static let releaseGraceSeconds: TimeInterval = 1.5

  private var entries: [String: Entry] = [:]
  private var retained: Set<String> = []

  func retainArtifacts(_ keys: [String]) {
    let next = Set(keys.prefix(3))
    let removed = retained.subtracting(next)
    retained = next
    for key in removed where entries[key]?.owner?.parked != false {
      dispose(sessionKey: key)
    }
  }

  func revealArtifact(sessionKey: String, routeKey: String) {
    guard let entry = entries[sessionKey], let owner = entry.owner, owner.parked,
      let surface = sequence(first: owner as UIView, next: { $0.superview })
        .first(where: { $0 is BottegaArtifactSurface }) as? BottegaArtifactSurface
    else { return }
    surface.requestReveal(routeKey: routeKey) { [weak self, weak entry, weak owner, weak surface] in
      guard let self, let entry, let owner, let surface,
        self.retained.contains(sessionKey), self.entries[sessionKey] === entry,
        entry.owner === owner, owner.parked, owner.isDescendant(of: surface),
        entry.webView.superview === owner, !entry.webView.isLoading, entry.failedUrl == nil
      else { return false }
      return BottegaTunnelPageBridge.matchesArtifact(entry.webView.url, expected: entry.propUrl)
    }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if let (key, _) = entries.first(where: { $0.value.webView === webView && $0.value.owner?.parked != false }) {
      dispose(sessionKey: key)
    }
  }

  func acquire(
    sessionKey: String,
    environmentId: String,
    owner: T3TunnelWebView
  ) -> AcquiredWebView? {
    guard let entry = entries[sessionKey], entry.environmentId == environmentId else {
      return nil
    }
    // A desktop preload or full-screen route can still own the page on the first mount.
    if owner.parked, let current = entry.owner, current !== owner {
      entry.waitingHost = owner
      return nil
    }
    entry.releaseWorkItem?.cancel()
    entry.releaseWorkItem = nil
    if entry.waitingHost === owner { entry.waitingHost = nil }
    if owner.parked || entry.owner?.parked == true || (entry.owner == nil && retained.contains(sessionKey)) {
      entry.webView.setAllMediaPlaybackSuspended(owner.parked, completionHandler: nil)
    }
    if let previousOwner = entry.owner, previousOwner !== owner {
      if previousOwner.parked { entry.waitingHost = previousOwner }
      previousOwner.detachPooledWebViewForHandoff()
    }
    entry.owner = owner
    return AcquiredWebView(
      webView: entry.webView,
      propUrl: entry.propUrl,
      requestedUrl: entry.requestedUrl,
      failedUrl: entry.failedUrl
    )
  }

  func register(
    sessionKey: String,
    environmentId: String,
    webView: BottegaTunnelPage,
    propUrl: String?,
    requestedUrl: URL?,
    owner: T3TunnelWebView
  ) {
    if let existing = entries.removeValue(forKey: sessionKey) {
      existing.releaseWorkItem?.cancel()
      existing.owner?.detachPooledWebViewForHandoff()
      existing.webView.removeFromSuperview()
    }
    entries[sessionKey] = Entry(
      environmentId: environmentId,
      webView: webView,
      propUrl: propUrl,
      requestedUrl: requestedUrl,
      failedUrl: nil,
      owner: owner
    )
  }

  func updateState(
    sessionKey: String,
    owner: T3TunnelWebView,
    propUrl: String?,
    requestedUrl: URL?,
    failedUrl: URL?
  ) {
    guard let entry = entries[sessionKey], entry.owner === owner else { return }
    entry.propUrl = propUrl
    entry.requestedUrl = requestedUrl
    entry.failedUrl = failedUrl
  }

  func cancelPendingRelease(sessionKey: String, owner: T3TunnelWebView) {
    guard let entry = entries[sessionKey], entry.owner === owner else { return }
    entry.releaseWorkItem?.cancel()
    entry.releaseWorkItem = nil
  }

  func scheduleRelease(sessionKey: String, owner: T3TunnelWebView?) {
    guard let entry = entries[sessionKey] else { return }
    if let owner {
      guard entry.owner === owner else { return }
    } else if entry.owner != nil {
      return
    }
    entry.releaseWorkItem?.cancel()
    if retained.contains(sessionKey), entry.owner == nil, entry.failedUrl == nil {
      entry.webView.navigationDelegate = self
      entry.releaseWorkItem = nil
      if let host = entry.waitingHost, host.parked, host.superview != nil {
        host.attachWebView()
      }
      if entry.owner == nil {
        entry.webView.setAllMediaPlaybackSuspended(true, completionHandler: nil)
      }
      return
    }
    let workItem = DispatchWorkItem { [weak self, weak entry] in
      guard let self, let entry, self.entries[sessionKey] === entry else { return }
      if entry.owner == nil || entry.owner === owner {
        self.entries.removeValue(forKey: sessionKey)
        entry.owner?.detachPooledWebViewForHandoff()
        entry.webView.navigationDelegate = nil
        entry.webView.removeFromSuperview()
      }
    }
    entry.releaseWorkItem = workItem
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.releaseGraceSeconds, execute: workItem)
  }

  func dispose(sessionKey: String) {
    guard let entry = entries.removeValue(forKey: sessionKey) else { return }
    entry.releaseWorkItem?.cancel()
    entry.owner?.detachPooledWebViewForHandoff()
    entry.webView.navigationDelegate = nil
    entry.webView.removeFromSuperview()
  }
}

/// Per-view pooling state machine held by `T3TunnelWebView` so the inherited view only makes small
/// annotated calls for batched prop commit, live handoff acquisition, and release scheduling.
@MainActor
final class BottegaTunnelWebViewHost {
  private nonisolated let keyLock = NSLock()
  private nonisolated(unsafe) var storedSessionKey: String?
  private var pendingEnvironmentId: String?
  private(set) var lastPropUrl: String?
  private var hasLoadedCurrentWebView = false
  private var propsCommitted = false
  private(set) var parked = false

  func setParked(_ value: Bool, owner: T3TunnelWebView, webView: WKWebView?, onResume: () -> Void) {
    guard value != parked else { return }
    parked = value
    if value { owner.endEditing(true) }
    guard let webView else {
      if !value { owner.attachWebView() }
      return
    }
    webView.setAllMediaPlaybackSuspended(value, completionHandler: nil)
    if !value { onResume() }
  }

  nonisolated var currentSessionKey: String? {
    keyLock.withLock { storedSessionKey }
  }

  private var sessionKey: String? { currentSessionKey }

  func setSessionKey(_ key: String?) {
    keyLock.withLock { storedSessionKey = (key?.isEmpty == false) ? key : nil }
  }

  /// Defers initial environment binding until `commitProps` runs so `sessionKey` arrives first.
  func deferInitialEnvironment(_ environmentId: String) -> Bool {
    guard !propsCommitted else { return false }
    pendingEnvironmentId = environmentId
    return true
  }

  func commitProps() -> String? {
    propsCommitted = true
    let next = pendingEnvironmentId
    pendingEnvironmentId = nil
    return next
  }

  /// Acquires an existing live WebView for `sessionKey` as a zero-reload handoff.
  /// Always keeps the live page even when the incoming `url` prop reflects an in-page navigation.
  func acquireForHandoff(
    environmentId: String,
    incomingPropUrl: String?,
    owner: T3TunnelWebView
  ) -> BottegaTunnelWebViewPool.AcquiredWebView? {
    guard let sessionKey,
      let acquired = BottegaTunnelWebViewPool.shared.acquire(
        sessionKey: sessionKey,
        environmentId: environmentId,
        owner: owner
      )
    else {
      return nil
    }
    // Treat pooled acquisition as a live handoff: record the incoming prop URL without reloading.
    lastPropUrl = incomingPropUrl ?? acquired.propUrl
    hasLoadedCurrentWebView = true
    BottegaTunnelWebViewPool.shared.updateState(
      sessionKey: sessionKey,
      owner: owner,
      propUrl: lastPropUrl,
      requestedUrl: acquired.requestedUrl,
      failedUrl: acquired.failedUrl
    )
    return acquired
  }

  func registerNew(
    environmentId: String,
    webView: BottegaTunnelPage,
    propUrl: String?,
    requestedUrl: URL?,
    owner: T3TunnelWebView
  ) {
    hasLoadedCurrentWebView = false
    guard let sessionKey else { return }
    BottegaTunnelWebViewPool.shared.register(
      sessionKey: sessionKey,
      environmentId: environmentId,
      webView: webView,
      propUrl: propUrl,
      requestedUrl: requestedUrl,
      owner: owner
    )
  }

  func shouldSkipPropLoad(_ url: String) -> Bool {
    guard sessionKey != nil else { return false }
    if hasLoadedCurrentWebView && url == lastPropUrl { return true }
    lastPropUrl = url
    hasLoadedCurrentWebView = true
    return false
  }

  func syncState(owner: T3TunnelWebView, requestedUrl: URL?, failedUrl: URL?) {
    guard let sessionKey else { return }
    BottegaTunnelWebViewPool.shared.updateState(
      sessionKey: sessionKey,
      owner: owner,
      propUrl: lastPropUrl,
      requestedUrl: requestedUrl,
      failedUrl: failedUrl
    )
  }

  /// Removing from superview alone does not destroy a mounted React view (e.g. navigation stack
  /// or split-view transitions); keep the live WKWebView intact and leave teardown to `deinit`.
  func didMoveToSuperview(hasSuperview: Bool, owner: T3TunnelWebView) {
    guard let sessionKey, hasSuperview else { return }
    BottegaTunnelWebViewPool.shared.cancelPendingRelease(sessionKey: sessionKey, owner: owner)
  }

  nonisolated static func scheduleReleaseOnDeinit(sessionKey: String?) {
    guard let sessionKey else { return }
    Task { @MainActor in
      BottegaTunnelWebViewPool.shared.scheduleRelease(sessionKey: sessionKey, owner: nil)
    }
  }
}
#endif
