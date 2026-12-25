import ExpoModulesCore
import Foundation

public final class T3PreviewTunnelModule: Module {
  public func definition() -> ModuleDefinition {
    Name("T3PreviewTunnel")

    Function("resolveAccess") { (requestId: String, url: String?) in
      T3TunnelAccess.shared.resolve(requestId: requestId, url: url)
    }

    // bottega: Cache ticketed tunnel URLs in native, pre-warm mux sockets, and dispose pooled WebViews.
    Function("setAccess") {
      (environmentId: String, url: String?, expiresAtMs: Double, muxSupported: Bool) in
      BottegaTunnelAccessCache.shared.update(
        environmentId: environmentId,
        url: url,
        expiresAtMs: expiresAtMs,
        muxSupported: muxSupported
      )
    }

    Function("prewarm") { (environmentId: String) in
      Task { @MainActor in
        T3EnvironmentProxy.prewarm(environmentId: environmentId)
      }
    }

    Function("disposeSession") { (sessionKey: String) in
      Task { @MainActor in
        BottegaTunnelWebViewPool.shared.dispose(sessionKey: sessionKey)
      }
    }

    // bottega: Retain only the artifact sessions selected by the mobile catalog.
    Function("retainArtifactSessions") { (keys: [String]) in
      Task { @MainActor in
        BottegaTunnelWebViewPool.shared.retainArtifacts(keys)
      }
    }

    // bottega: Show a verified editor if React misses the next display refresh.
    Function("revealArtifact") { (sessionKey: String, routeKey: String) in
      Task { @MainActor in
        BottegaTunnelWebViewPool.shared.revealArtifact(sessionKey: sessionKey, routeKey: routeKey)
      }
    }

    View(T3TunnelWebView.self) {
      // bottega: Expose onPageMessage so injected scripts can forward Open Artifact actions to React Native.
      Events("onAccessRequest", "onNavigationChange", "onLoadError", "onPageScroll", "onPageMessage")

      // bottega: An offscreen preview can reuse an editor, never create or steal one.
      Prop("parked") { (view: T3TunnelWebView, parked: Bool) in
        view.setPreviewParked(parked)
      }

      Prop("environmentId") { (view: T3TunnelWebView, environmentId: String) in
        view.setEnvironment(environmentId)
      }

      // bottega: Share a live WKWebView across third-column and fullscreen hosts using sessionKey.
      Prop("sessionKey") { (view: T3TunnelWebView, sessionKey: String?) in
        view.setSessionKey(sessionKey)
      }

      Prop("topInset") { (view: T3TunnelWebView, inset: Double) in
        view.setTopInset(CGFloat(inset))
      }

      // bottega: Inject multi-frame collaboration scripts scoped to a verified Open Artifact origin.
      Prop("injectedJavaScript") { (view: T3TunnelWebView, script: String?) in
        view.setInjectedJavaScript(script)
      }

      Prop("bridgeAllowedOrigin") { (view: T3TunnelWebView, origin: String?) in
        view.setBridgeAllowedOrigin(origin)
      }

      Prop("url") { (view: T3TunnelWebView, url: String) in
        view.load(url)
      }

      // bottega: Defer initial WebView attachment until environmentId, sessionKey, and url props are committed together.
      OnViewDidUpdateProps { (view: T3TunnelWebView) in
        view.commitProps()
      }

      AsyncFunction("loadUrl") { (view: T3TunnelWebView, url: String) in
        view.navigate(url)
      }.runOnQueue(.main)

      AsyncFunction("goBack") { (view: T3TunnelWebView) in
        view.goBack()
      }.runOnQueue(.main)

      AsyncFunction("goForward") { (view: T3TunnelWebView) in
        view.goForward()
      }.runOnQueue(.main)

      AsyncFunction("reload") { (view: T3TunnelWebView) in
        view.reload()
      }.runOnQueue(.main)

      // bottega: Run origin-verified JavaScript commands (e.g. replaying held artifact feedback).
      AsyncFunction("evaluateJavaScript") { (view: T3TunnelWebView, script: String) in
        view.evaluateBridgeJavaScript(script)
      }.runOnQueue(.main)
    }

    // bottega: The ordinary tunnel remains the default native view.
    View(BottegaArtifactSurface.self) {
      ViewName("ArtifactSurface")
      Prop("routeKey") { (view: BottegaArtifactSurface, key: String) in view.routeKey = key }
      Prop("active") { (view: BottegaArtifactSurface, active: Bool) in view.active = active }
      OnViewDidUpdateProps { (view: BottegaArtifactSurface) in view.commitVisibility() }
    }
  }
}

/// Pending asks for a tunnel URL. JavaScript owns the environment's credentials and the route in
/// use, so every connection asks it for a freshly ticketed URL.
final class T3TunnelAccess {
  static let shared = T3TunnelAccess()

  private let lock = NSLock()
  private var pending: [String: (String?) -> Void] = [:]
  private var nextId = 0

  func request(ask: (String) -> Void, completion: @escaping (String?) -> Void) {
    let requestId: String = lock.withLock {
      nextId += 1
      let requestId = "preview-tunnel-\(nextId)"
      pending[requestId] = completion
      return requestId
    }
    DispatchQueue.global().asyncAfter(deadline: .now() + 15) { [weak self] in
      self?.resolve(requestId: requestId, url: nil)
    }
    ask(requestId)
  }

  func resolve(requestId: String, url: String?) {
    let completion = lock.withLock { pending.removeValue(forKey: requestId) }
    completion?(url)
  }
}
