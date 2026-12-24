// [INPUT]: WKWebView instances, verified artifact shell URL (origin + exact /a/art_... path), dynamic injected JavaScript, and page-to-native message callbacks.
// [OUTPUT]: Main-frame origin- and exact-artifact-path-verified WKScriptMessageHandler proxy and multi-frame WKUserScript + live evaluation controller for TunnelWebView.
// [POS]: Encapsulates iOS script injection and verified bidirectional page messaging so inherited T3TunnelWebView.swift stays minimal.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

private struct BottegaAllowedShellTarget: Equatable {
  let scheme: String
  let normalizedHost: String
  let port: Int
  let shellPath: String
}

private enum BottegaArtifactOriginGuard {
  private static let shellPathRegex = try? NSRegularExpression(
    pattern: "^/a/art_[0-9a-z]{10,40}$"
  )

  private static func isLoopbackOrStandIn(_ host: String) -> Bool {
    let lower = host.lowercased()
    return lower == T3Loopback.standInHost || lower == "localhost" || lower == "127.0.0.1"
      || lower == "::1" || lower == "[::1]"
  }

  private static func effectivePort(scheme: String, port: Int?) -> Int {
    if let port { return port }
    return scheme == "https" ? 443 : 80
  }

  private static func normalizeShellPath(_ rawPath: String?) -> String? {
    guard let rawPath, !rawPath.isEmpty else { return nil }
    let trimmed =
      (rawPath.count > 1 && rawPath.hasSuffix("/")) ? String(rawPath.dropLast()) : rawPath
    let range = NSRange(trimmed.startIndex..<trimmed.endIndex, in: trimmed)
    guard shellPathRegex?.firstMatch(in: trimmed, range: range) != nil else { return nil }
    return trimmed
  }

  static func parseShellTarget(_ raw: String?) -> BottegaAllowedShellTarget? {
    guard let raw, !raw.isEmpty, let url = URL(string: raw),
      let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
      let host = url.host,
      let shellPath = normalizeShellPath(url.path)
    else { return nil }
    let normalizedHost = isLoopbackOrStandIn(host) ? T3Loopback.standInHost : host.lowercased()
    return BottegaAllowedShellTarget(
      scheme: scheme,
      normalizedHost: normalizedHost,
      port: effectivePort(scheme: scheme, port: url.port),
      shellPath: shellPath
    )
  }

  static func matchesShellTarget(_ url: URL?, allowed: BottegaAllowedShellTarget?) -> Bool {
    guard let url, let allowed,
      let scheme = url.scheme?.lowercased(),
      let host = url.host?.lowercased(),
      let path = normalizeShellPath(url.path)
    else { return false }
    guard scheme == allowed.scheme else { return false }
    let normalizedHost = isLoopbackOrStandIn(host) ? T3Loopback.standInHost : host
    guard normalizedHost == allowed.normalizedHost else { return false }
    guard effectivePort(scheme: scheme, port: url.port) == allowed.port else { return false }
    return path == allowed.shellPath
  }
}

private final class BottegaScriptMessageProxy: NSObject, WKScriptMessageHandler {
  var onMessage: ((WKScriptMessage) -> Void)?

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    onMessage?(message)
  }
}

/// Manages document-start multi-frame `WKUserScript` injection, live `evaluateJavaScript` updates,
/// and main-frame origin-/exact-artifact-path-verified `window.webkit.messageHandlers.bottegaBridge`
/// messages across pooled handoffs. Cross-port child editor iframes communicate with the verified
/// Shell via token-authenticated `postMessage`, and only the Shell main frame talks to native.
@MainActor
final class BottegaTunnelPageBridge {
  static let handlerName = "bottegaBridge"

  static func matchesArtifact(_ url: URL?, expected: String?) -> Bool {
    BottegaArtifactOriginGuard.matchesShellTarget(
      url, allowed: BottegaArtifactOriginGuard.parseShellTarget(expected)
    )
  }

  private var injectedJavaScript: String?
  private var allowedTarget: BottegaAllowedShellTarget?
  private var proxy: BottegaScriptMessageProxy?
  private weak var attachedWebView: WKWebView?

  func setInjectedJavaScript(_ script: String?, on webView: WKWebView?) {
    let normalized = (script?.isEmpty == false) ? script : nil
    guard normalized != injectedJavaScript else { return }
    injectedJavaScript = normalized
    guard let webView else { return }
    syncUserScripts(on: webView)
    evaluateCurrentScript(on: webView)
  }

  func setAllowedOrigin(_ originOrUrl: String?, on webView: WKWebView?) {
    let parsed = BottegaArtifactOriginGuard.parseShellTarget(originOrUrl)
    guard parsed != allowedTarget else { return }
    allowedTarget = parsed
    guard let webView else { return }
    syncUserScripts(on: webView)
    evaluateCurrentScript(on: webView)
  }

  func attach(to webView: WKWebView, onMessage: @escaping (String) -> Void) {
    let controller = webView.configuration.userContentController
    controller.removeScriptMessageHandler(forName: Self.handlerName)
    let proxy = BottegaScriptMessageProxy()
    proxy.onMessage = { [weak self] message in
      guard let self, let attached = self.attachedWebView, message.webView === attached else {
        return
      }
      guard message.frameInfo.isMainFrame else { return }
      guard let allowed = self.allowedTarget else { return }
      guard BottegaArtifactOriginGuard.matchesShellTarget(attached.url, allowed: allowed) else {
        return
      }
      let frameUrl = message.frameInfo.request.url
      guard BottegaArtifactOriginGuard.matchesShellTarget(frameUrl, allowed: allowed) else {
        return
      }
      if let text = message.body as? String {
        onMessage(text)
      } else if JSONSerialization.isValidJSONObject(message.body),
        let data = try? JSONSerialization.data(withJSONObject: message.body),
        let text = String(data: data, encoding: .utf8)
      {
        onMessage(text)
      }
    }
    controller.add(proxy, name: Self.handlerName)
    self.proxy = proxy
    self.attachedWebView = webView
    syncUserScripts(on: webView)
    evaluateCurrentScript(on: webView)
  }

  func detach() {
    proxy?.onMessage = nil
    if let webView = attachedWebView {
      webView.configuration.userContentController.removeScriptMessageHandler(
        forName: Self.handlerName
      )
    }
    proxy = nil
    attachedWebView = nil
  }

  func didFinishNavigation(on webView: WKWebView) {
    evaluateCurrentScript(on: webView)
  }

  func evaluateJavaScript(_ script: String, on webView: WKWebView?) {
    guard let webView, webView === attachedWebView,
      BottegaArtifactOriginGuard.matchesShellTarget(webView.url, allowed: allowedTarget)
    else { return }
    webView.evaluateJavaScript(script, completionHandler: nil)
  }

  private func syncUserScripts(on webView: WKWebView) {
    let controller = webView.configuration.userContentController
    controller.removeAllUserScripts()
    BottegaTunnelUserScripts.install(on: controller)
    if let script = injectedJavaScript, allowedTarget != nil {
      controller.addUserScript(
        WKUserScript(
          source: script,
          injectionTime: .atDocumentStart,
          forMainFrameOnly: false
        )
      )
    }
  }

  private func evaluateCurrentScript(on webView: WKWebView) {
    guard let script = injectedJavaScript,
      BottegaArtifactOriginGuard.matchesShellTarget(webView.url, allowed: allowedTarget)
    else { return }
    webView.evaluateJavaScript(script, completionHandler: nil)
  }
}
