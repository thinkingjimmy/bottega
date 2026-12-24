package expo.modules.t3previewtunnel

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs

/**
 * A webview whose loopback is another environment's: `localhost` requests go to a SOCKS listener
 * in this process, which carries each connection over the environment's tunnel.
 *
 * Android's proxy override applies to every WebView in the app, so it is set while this view is
 * attached and cleared when it detaches. Other webviews here never load loopback pages. Each
 * environment gets its own WebView profile, so one environment's localhost cookies and storage
 * never reach another's.
 */
@SuppressLint("SetJavaScriptEnabled")
class T3TunnelWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  private val onAccessRequest by EventDispatcher()
  private val onNavigationChange by EventDispatcher()
  private val onLoadError by EventDispatcher()
  private val onPageScroll by EventDispatcher()
  // bottega: Emit messages posted from injected scripts via window.__bottegaBridge.postMessage.
  private val onPageMessage by EventDispatcher()
  private val main = Handler(Looper.getMainLooper())
  private var webView: WebView? = null
  // bottega: Read on Chromium's IO thread by shouldInterceptRequest while suspended behind another environment.
  @Volatile internal var proxied = false
  private var pendingUrl: String? = null
  private var loading = false
  private var environmentId: String? = null
  private var reportedScrollY = 0f
  // bottega: Delegate session pooling, batched prop deferral, and live handoff state to BottegaTunnelWebViewHost.
  private val bottegaHost = BottegaTunnelWebViewHost()
  // bottega: The compact workspace can park a mounted editor without owning the shared proxy.
  internal val parked get() = bottegaHost.parked
  // bottega: Delegate script injection and JS message bridging to BottegaTunnelPageBridge.
  private val bottegaBridge = BottegaTunnelPageBridge()

  // bottega: Forward sessionKey, bridge config, and batched prop commit into Bottega helpers.
  fun setSessionKey(sessionKey: String?) = bottegaHost.setSessionKey(sessionKey)
  fun setInjectedJavaScript(script: String?) = bottegaBridge.setInjectedJavaScript(script, webView)
  fun setBridgeAllowedOrigin(origin: String?) = bottegaBridge.setAllowedOrigin(origin, webView)
  fun evaluateBridgeJavaScript(script: String) =
    main.post { bottegaBridge.evaluateJavaScript(script, webView) }
  fun commitProps() { bottegaHost.commitProps()?.let { setEnvironment(it) } }
  // bottega: Keep Chromium attached for a warm reopen without running hidden requests.
  fun setPreviewParked(value: Boolean) = bottegaHost.setParked(value, this, environmentId, webView)
  internal fun matchesArtifact(view: WebView) = bottegaBridge.matchesArtifact(view)
  internal fun dispatchAccessRequest(requestId: String) =
    onAccessRequest(mapOf("requestId" to requestId))

  // bottega: Suspend and guard pooled WebView before detaching from this host (handoff or grace park).
  internal fun detachPooledWebViewForHandoff(stopInFlight: Boolean = true) {
    bottegaBridge.detach()
    val current = webView ?: return
    BottegaAndroidEnvironmentProxy.parkWebView(current, stopInFlight = stopInFlight)
    current.webChromeClient = null
    current.setOnScrollChangeListener(null)
    // bottega: Finish the native-stack exit transition while the page is still a child.
    endViewTransition(current)
    removeView(current)
    webView = null
  }

  fun setEnvironment(environmentId: String) {
    // bottega: Defer initial bind until commitProps() delivers sessionKey.
    if (bottegaHost.deferInitialEnvironment(environmentId)) return
    if (environmentId == this.environmentId) return
    // A different environment never reuses this WebView or its profile.
    destroyWebView()
    this.environmentId = environmentId
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
      fail("This WebView cannot keep environments apart. Update Android System WebView.")
      return
    }
    ensureWebViewAttached(environmentId)
    // bottega: Hidden previews cannot acquire the process-wide proxy.
    if (bottegaHost.attachedToWindow && !parked) attachProxy(environmentId)
  }

  // bottega: Re-acquire pooled WebView or create a fresh one (used on initial mount and reattach after handoff/release).
  internal fun ensureWebViewAttached(environmentId: String) {
    if (webView != null) return
    val acquired = bottegaHost.acquireForHandoff(environmentId, pendingUrl, this)
    if (acquired != null) {
      installClients(acquired.webView)
      addView(acquired.webView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
      this.webView = acquired.webView
      this.loading = acquired.loading
      this.pendingUrl = null
      // bottega: Rebind JS message bridge and apply latest injected script after pooled handoff.
      bottegaBridge.attach(acquired.webView) { data -> onPageMessage(mapOf("data" to data)) }
      report(null)
      return
    }
    // bottega: Only reuse a complete editor while hidden. Never boot another WebView.
    if (parked) return
    val profile = "t3-preview-tunnel-$environmentId"
    ProfileStore.getInstance().getOrCreateProfile(profile)
    val webView = WebView(context)
    // The profile must be set before anything else touches this WebView.
    WebViewCompat.setProfile(webView, profile)
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    // bottega: Keep network loads blocked until this environment's proxy override is confirmed active.
    if (!proxied) runCatching { webView.settings.blockNetworkLoads = true }
    installClients(webView)
    addView(webView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    this.webView = webView
    // bottega: Attach document-start/post-load script injector and JS message bridge.
    bottegaBridge.attach(webView) { data -> onPageMessage(mapOf("data" to data)) }
    val targetUrl = pendingUrl ?: bottegaHost.lastPropUrl
    bottegaHost.registerNew(environmentId, webView, targetUrl, this)
    targetUrl?.let { loadUrl(it) }
  }

  private fun installClients(webView: WebView) {
    webView.webViewClient = object : WebViewClient() {
      // bottega: A mounted editor can lose its renderer while parked.
      override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail) =
        bottegaHost.rendererGone(view, this@T3TunnelWebView.webView, bottegaBridge) { url ->
          this@T3TunnelWebView.webView = null
          fail("The preview process stopped.", url)
        }

      // bottega: Block loopback network loads and navigations while another environment owns the proxy.
      override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest
      ): WebResourceResponse? = BottegaAndroidEnvironmentProxy.interceptIfSuspended(proxied, request)

      override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest
      ): Boolean = !proxied

      override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) = report(true)

      override fun onPageFinished(view: WebView, url: String?) {
        // bottega: Re-apply injected collaboration script once the page finishes loading.
        bottegaBridge.onPageFinished(view)
        report(false)
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) =
        report(null)

      override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError
      ) {
        if (request.isForMainFrame) {
          // bottega: Read latest failure from the shared environment proxy.
          fail(
            error.description.toString(),
            request.url.toString(),
            BottegaAndroidEnvironmentProxy.lastFailure(environmentId)
          )
        }
      }
    }
    webView.webChromeClient = object : WebChromeClient() {
      override fun onReceivedTitle(view: WebView, title: String?) = report(null)
    }
    webView.setOnScrollChangeListener { _, _, scrollY, _, _ -> reportScroll(scrollY) }
  }

  private fun fail(description: String, url: String = "", failure: TunnelFailure? = null) {
    onLoadError(
      mapOf(
        "code" to -1,
        "description" to description,
        "url" to url,
        "cause" to (failure?.cause ?: "")
      )
    )
  }

  /** Reports the page's scroll position in steps, enough for the bar to follow its direction. */
  private fun reportScroll(scrollY: Int) {
    val y = scrollY / resources.displayMetrics.density
    val moved = abs(y - reportedScrollY) >= SCROLL_STEP_DP
    if (!moved && !(y == 0f && reportedScrollY != 0f)) return
    reportedScrollY = y
    onPageScroll(mapOf("y" to y))
  }

  // bottega: The host reports the resumed page after presentation.
  internal fun report(nowLoading: Boolean?) {
    val webView = webView ?: return
    if (nowLoading != null) loading = nowLoading
    // bottega: Keep pooled loading state synced across handoffs.
    bottegaHost.syncState(this, loading)
    onNavigationChange(
      mapOf(
        "url" to (webView.url ?: ""),
        "title" to (webView.title ?: ""),
        "loading" to loading,
        "canGoBack" to webView.canGoBack(),
        "canGoForward" to webView.canGoForward()
      )
    )
  }

  // bottega: The host restores proxy ownership on a warm reopen.
  internal fun attachProxy(environmentId: String) {
    // bottega: Share an environment-aware SocksListener + ProxyController; suspend while another env owns the proxy.
    BottegaAndroidEnvironmentProxy.attach(
      view = this,
      environmentId = environmentId,
      onReady = {
        // bottega: An asynchronous proxy callback can arrive after parking.
        if (parked || !bottegaHost.attachedToWindow || this.environmentId != environmentId) return@attach
        proxied = true
        BottegaAndroidEnvironmentProxy.resumeWebView(webView)
        pendingUrl?.let { setPropUrl(it) }
      },
      onSuspend = {
        proxied = false
        BottegaAndroidEnvironmentProxy.suspendWebView(webView)
      },
      onUnsupported = { fail("This WebView cannot route localhost.") }
    )
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // bottega: Keep pooled WebView intact or re-acquire/recreate on reattach, then bind the shared proxy.
    bottegaHost.onAttached(this)
    environmentId?.let { envId ->
      ensureWebViewAttached(envId)
      // bottega: Reattaching the workspace must not wake background editors.
      if (!parked) attachProxy(envId)
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    // bottega: Suspend network loads and release proxy ownership while keeping pooled WebViews alive.
    proxied = false
    BottegaAndroidEnvironmentProxy.suspendWebView(webView)
    bottegaHost.onDetached(this, environmentId)
  }

  /** Called when React removes the view; a detach alone keeps the page for a reattach. */
  fun destroyWebView() {
    // bottega: Defer destruction for pooled WebViews during the handoff grace window.
    if (bottegaHost.handleDestroy(this, environmentId)) return
    bottegaBridge.detach()
    webView?.let {
      removeView(it)
      it.destroy()
    }
    webView = null
  }

  // bottega: Skip redundant prop loads after a live handoff or unchanged url prop.
  fun setPropUrl(url: String) {
    val webView = webView
    if (!proxied || webView == null) {
      pendingUrl = url
      return
    }
    pendingUrl = null
    if (bottegaHost.shouldSkipPropLoad(url)) return
    bottegaHost.syncState(this, loading)
    webView.loadUrl(url)
  }

  /** Opens `url`, even when it is the address already showing. */
  fun loadUrl(url: String) {
    val webView = webView
    if (!proxied || webView == null) {
      pendingUrl = url
      return
    }
    pendingUrl = null
    // bottega: Sync explicit address-bar navigation with the pool.
    bottegaHost.recordExplicitLoad(url)
    bottegaHost.syncState(this, loading)
    webView.loadUrl(url)
  }

  // bottega: Ignore history/reload commands while suspended behind another environment's proxy.
  fun goBack() = main.post { if (proxied) webView?.goBack() }

  fun goForward() = main.post { if (proxied) webView?.goForward() }

  // bottega: A renderer failure leaves the visible host without a WebView.
  fun reload() = main.post {
    if (proxied) bottegaHost.reload(webView, environmentId, ::ensureWebViewAttached)
  }

  private companion object {
    const val SCROLL_STEP_DP = 24f
  }
}
