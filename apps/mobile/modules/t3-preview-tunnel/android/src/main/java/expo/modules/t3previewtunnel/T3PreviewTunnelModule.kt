package expo.modules.t3previewtunnel

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class T3PreviewTunnelModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("T3PreviewTunnel")

    Function("resolveAccess") { requestId: String, url: String? ->
      TunnelAccess.resolve(requestId, url)
    }

    // bottega: Cache ticketed tunnel URLs in native, pre-warm mux sockets, and dispose pooled WebViews.
    Function("setAccess") {
      environmentId: String,
      url: String?,
      expiresAtMs: Double,
      muxSupported: Boolean ->
      BottegaTunnelAccessCache.update(environmentId, url, expiresAtMs, muxSupported)
    }

    Function("prewarm") { environmentId: String ->
      appContext.reactContext?.let { BottegaAndroidEnvironmentProxy.prewarm(it, environmentId) }
    }

    Function("disposeSession") { sessionKey: String ->
      BottegaTunnelWebViewPool.dispose(sessionKey)
    }

    // bottega: Retain only the artifact sessions selected by the mobile catalog.
    Function("retainArtifactSessions") { keys: List<String> ->
      BottegaTunnelWebViewPool.retainArtifacts(keys)
    }

    // bottega: Reveal the already mounted editor before the workspace commits the selection.
    Function("revealArtifact") { sessionKey: String, routeKey: String ->
      BottegaTunnelWebViewPool.revealArtifact(sessionKey, routeKey)
    }

    // bottega: Trim parked renderers when Android asks the app to release memory.
    OnCreate { appContext.reactContext?.applicationContext?.registerComponentCallbacks(BottegaTunnelWebViewPool) }
    OnDestroy {
      appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(BottegaTunnelWebViewPool)
      BottegaTunnelWebViewPool.retainArtifacts(emptyList())
    }

    View(T3TunnelWebView::class) {
      // bottega: Expose onPageMessage so injected scripts can forward Open Artifact actions to React Native.
      Events("onAccessRequest", "onNavigationChange", "onLoadError", "onPageScroll", "onPageMessage")

      OnViewDestroys { view: T3TunnelWebView -> view.destroyWebView() }

      // bottega: Let a hidden editor release proxy ownership without reparenting it.
      Prop("parked") { view: T3TunnelWebView, parked: Boolean -> view.setPreviewParked(parked) }

      Prop("environmentId") { view: T3TunnelWebView, environmentId: String ->
        view.setEnvironment(environmentId)
      }
      // bottega: Share a live WebView across split-column and fullscreen hosts using sessionKey.
      Prop("sessionKey") { view: T3TunnelWebView, sessionKey: String? ->
        view.setSessionKey(sessionKey)
      }
      // bottega: Inject collaboration scripts scoped to a verified Open Artifact origin.
      Prop("injectedJavaScript") { view: T3TunnelWebView, script: String? ->
        view.setInjectedJavaScript(script)
      }
      Prop("bridgeAllowedOrigin") { view: T3TunnelWebView, origin: String? ->
        view.setBridgeAllowedOrigin(origin)
      }
      // bottega: Skip reload when url prop matches a reparented pooled session.
      Prop("url") { view: T3TunnelWebView, url: String -> view.setPropUrl(url) }

      // bottega: Defer initial WebView attachment until environmentId, sessionKey, and url are all set.
      OnViewDidUpdateProps { view: T3TunnelWebView -> view.commitProps() }

      AsyncFunction("loadUrl") { view: T3TunnelWebView, url: String ->
        view.post { view.loadUrl(url) }
      }

      AsyncFunction("goBack") { view: T3TunnelWebView -> view.goBack() }
      AsyncFunction("goForward") { view: T3TunnelWebView -> view.goForward() }
      AsyncFunction("reload") { view: T3TunnelWebView -> view.reload() }
      // bottega: Run origin-verified JavaScript commands (e.g. replaying held artifact feedback).
      AsyncFunction("evaluateJavaScript") { view: T3TunnelWebView, script: String ->
        view.evaluateBridgeJavaScript(script)
      }
    }

    // bottega: Keep the tunnel as the default view for all non-retained previews.
    View(BottegaArtifactSurface::class) {
      Name("ArtifactSurface")
      Prop("routeKey") { view: BottegaArtifactSurface, key: String -> view.routeKey = key }
      Prop("active") { view: BottegaArtifactSurface, active: Boolean -> view.active = active }
      OnViewDidUpdateProps { view: BottegaArtifactSurface -> view.commitVisibility() }
    }
  }
}

/**
 * Pending asks for a tunnel URL. JavaScript owns the environment's credentials and the route in
 * use, so every connection asks it for a freshly ticketed URL.
 */
internal object TunnelAccess {
  private val pending = ConcurrentHashMap<String, CompletableFuture<String?>>()
  private val nextId = AtomicInteger()

  /** Blocks the calling connection thread until JavaScript answers or 15 seconds pass. */
  fun request(ask: (String) -> Unit): String? {
    val requestId = "preview-tunnel-${nextId.incrementAndGet()}"
    val answer = CompletableFuture<String?>()
    pending[requestId] = answer
    return try {
      ask(requestId)
      answer.get(15, TimeUnit.SECONDS)
    } catch (_: Exception) {
      null
    } finally {
      pending.remove(requestId)
    }
  }

  fun resolve(requestId: String, url: String?) {
    pending[requestId]?.complete(url)
  }
}
