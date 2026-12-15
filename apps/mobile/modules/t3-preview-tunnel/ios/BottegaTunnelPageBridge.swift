// [INPUT]: WKWebView instances, dynamic injected JavaScript strings, and page-to-native message callbacks.
// [OUTPUT]: Leak-safe WKScriptMessageHandler proxy and multi-frame WKUserScript + live evaluation controller for TunnelWebView.
// [POS]: Encapsulates iOS script injection and bidirectional page messaging so inherited T3TunnelWebView.swift stays minimal.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import WebKit

private final class BottegaScriptMessageProxy: NSObject, WKScriptMessageHandler {
  var onMessage: ((String) -> Void)?

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    if let text = message.body as? String {
      onMessage?(text)
      return
    }
    if JSONSerialization.isValidJSONObject(message.body),
      let data = try? JSONSerialization.data(withJSONObject: message.body),
      let text = String(data: data, encoding: .utf8)
    {
      onMessage?(text)
    }
  }
}

/// Manages document-start multi-frame `WKUserScript` injection, live `evaluateJavaScript` updates,
/// and the `window.webkit.messageHandlers.bottegaBridge` channel across pooled `WKWebView` handoffs.
@MainActor
final class BottegaTunnelPageBridge {
  static let handlerName = "bottegaBridge"

  private var injectedJavaScript: String?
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

  func attach(to webView: WKWebView, onMessage: @escaping (String) -> Void) {
    let controller = webView.configuration.userContentController
    controller.removeScriptMessageHandler(forName: Self.handlerName)
    let proxy = BottegaScriptMessageProxy()
    proxy.onMessage = onMessage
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

  private func syncUserScripts(on webView: WKWebView) {
    let controller = webView.configuration.userContentController
    controller.removeAllUserScripts()
    BottegaTunnelUserScripts.install(on: controller)
    if let script = injectedJavaScript {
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
    guard let script = injectedJavaScript else { return }
    webView.evaluateJavaScript(script, completionHandler: nil)
  }
}
