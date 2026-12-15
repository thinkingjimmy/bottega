// [INPUT]: WKWebView instances, verified artifact shell origin, dynamic injected JavaScript, and page-to-native message callbacks.
// [OUTPUT]: Main-frame origin- and path-verified WKScriptMessageHandler proxy and multi-frame WKUserScript + live evaluation controller for TunnelWebView.
// [POS]: Encapsulates iOS script injection and verified bidirectional page messaging so inherited T3TunnelWebView.swift stays minimal.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

private enum BottegaArtifactOriginGuard {
  private static let shellPathRegex = try? NSRegularExpression(
    pattern: "^/a/art_[0-9a-z]{10,40}/?$"
  )

  private static func isLoopbackOrStandIn(_ host: String) -> Bool {
    let lower = host.lowercased()
    return lower == T3Loopback.standInHost || lower == "localhost" || lower == "127.0.0.1"
      || lower == "::1" || lower == "[::1]"
  }

  static func normalizeOrigin(_ raw: String?) -> URL? {
    guard let raw, !raw.isEmpty, let url = URL(string: raw),
      let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
      let host = url.host
    else { return nil }
    var components = URLComponents()
    components.scheme = scheme
    components.host = isLoopbackOrStandIn(host) ? T3Loopback.standInHost : host.lowercased()
    components.port = url.port
    return components.url
  }

  static func matchesOrigin(_ url: URL?, allowed: URL?) -> Bool {
    guard let url, let allowed,
      let scheme = url.scheme?.lowercased(),
      let host = url.host?.lowercased(),
      let allowedHost = allowed.host?.lowercased()
    else { return false }
    guard scheme == allowed.scheme?.lowercased() else { return false }
    let normalizedHost = isLoopbackOrStandIn(host) ? T3Loopback.standInHost : host
    guard normalizedHost == allowedHost else { return false }
    let effectivePort = { (u: URL) -> Int in
      if let port = u.port { return port }
      return u.scheme?.lowercased() == "https" ? 443 : 80
    }
    return effectivePort(url) == effectivePort(allowed)
  }

  static func isAllowedShellPath(_ path: String?) -> Bool {
    guard let path, !path.isEmpty else { return false }
    let range = NSRange(path.startIndex..<path.endIndex, in: path)
    return shellPathRegex?.firstMatch(in: path, range: range) != nil
  }

  static func isAllowedShellUrl(_ url: URL?, allowed: URL?) -> Bool {
    matchesOrigin(url, allowed: allowed) && isAllowedShellPath(url?.path)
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
/// and main-frame origin-/path-verified `window.webkit.messageHandlers.bottegaBridge` messages
/// across pooled handoffs. Cross-port child editor iframes communicate with the verified Shell via
/// token-authenticated `postMessage`, and only the Shell main frame talks to native.
@MainActor
final class BottegaTunnelPageBridge {
  static let handlerName = "bottegaBridge"

  private var injectedJavaScript: String?
  private var allowedOrigin: URL?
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

  func setAllowedOrigin(_ origin: String?, on webView: WKWebView?) {
    let normalized = BottegaArtifactOriginGuard.normalizeOrigin(origin)
    guard normalized != allowedOrigin else { return }
    allowedOrigin = normalized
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
      guard let allowed = self.allowedOrigin else { return }
      guard BottegaArtifactOriginGuard.isAllowedShellUrl(attached.url, allowed: allowed) else {
        return
      }
      let frameUrl = message.frameInfo.request.url
      guard BottegaArtifactOriginGuard.isAllowedShellUrl(frameUrl, allowed: allowed) else {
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
      BottegaArtifactOriginGuard.isAllowedShellUrl(webView.url, allowed: allowedOrigin)
    else { return }
    webView.evaluateJavaScript(script, completionHandler: nil)
  }

  private func syncUserScripts(on webView: WKWebView) {
    let controller = webView.configuration.userContentController
    controller.removeAllUserScripts()
    BottegaTunnelUserScripts.install(on: controller)
    if let script = injectedJavaScript, allowedOrigin != nil {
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
      BottegaArtifactOriginGuard.isAllowedShellUrl(webView.url, allowed: allowedOrigin)
    else { return }
    webView.evaluateJavaScript(script, completionHandler: nil)
  }
}
