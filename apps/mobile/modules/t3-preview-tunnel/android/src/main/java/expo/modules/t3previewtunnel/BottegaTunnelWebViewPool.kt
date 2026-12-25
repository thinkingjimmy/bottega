// [INPUT]: Live Android WebView instances, session keys, and environment proxy registrations across third-column and fullscreen hosts.
// [OUTPUT]: WebView handoff, in-place parking, early presentation, frame notification, and environment-aware proxy suspension.
// [POS]: Encapsulates pooling, batched prop deferral, live handoff, and Android ProxyController ownership so inherited T3TunnelWebView.kt stays minimal.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayInputStream
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicLong

/**
 * Environment-aware Android proxy manager holding one shared `SocksListener` +
 * `BottegaTunnelMuxClient` per environment. Because Android's `ProxyController` is app-wide,
 * hosts belonging to another environment are suspended while a newer environment owns the proxy,
 * and have their proxy override + readiness callback restored once the newer owner detaches.
 */
internal object BottegaAndroidEnvironmentProxy {
  private const val CLEAR_GRACE_MS = 1_500L

  private class EnvironmentSlot(
    val environmentId: String,
    val muxClient: BottegaTunnelMuxClient,
    val listener: SocksListener
  )

  private data class AttachedHost(
    val view: T3TunnelWebView,
    val environmentId: String,
    val onReady: () -> Unit,
    val onSuspend: () -> Unit
  )

  private val main = Handler(Looper.getMainLooper())
  private val slots = mutableMapOf<String, EnvironmentSlot>()
  private val hostsByEnv = mutableMapOf<String, MutableList<WeakReference<T3TunnelWebView>>>()
  private val attachedStack = mutableListOf<AttachedHost>()
  private var activeProxyEnvId: String? = null
  private var activeProxyPort: Int? = null
  private var proxyReady = false
  private var pendingClearRunnable: Runnable? = null

  fun prewarm(context: Context, environmentId: String) {
    main.post {
      val slot = getOrCreateSlot(context, environmentId)
      val cached = BottegaTunnelAccessCache.validEntry(environmentId)
      if (cached != null && cached.muxSupported) {
        slot.muxClient.prewarm(cached.url)
      }
    }
  }

  fun attach(
    view: T3TunnelWebView,
    environmentId: String,
    onReady: () -> Unit,
    onSuspend: () -> Unit,
    onUnsupported: () -> Unit
  ) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
      onUnsupported()
      return
    }
    pendingClearRunnable?.let { main.removeCallbacks(it) }
    pendingClearRunnable = null

    val list = hostsByEnv.getOrPut(environmentId) { mutableListOf() }
    list.removeAll { it.get() == null || it.get() === view }
    list.add(WeakReference(view))
    attachedStack.removeAll { it.view === view }
    attachedStack.add(AttachedHost(view, environmentId, onReady, onSuspend))

    // Suspend any attached hosts and parked pooled WebViews from other environments.
    for (host in attachedStack) {
      if (host.environmentId != environmentId) {
        host.onSuspend()
      }
    }
    BottegaTunnelWebViewPool.suspendOtherEnvironments(environmentId)

    val slot = getOrCreateSlot(view.context, environmentId)
    val cached = BottegaTunnelAccessCache.validEntry(environmentId)
    if (cached != null && cached.muxSupported) {
      slot.muxClient.prewarm(cached.url)
    }

    if (activeProxyEnvId == environmentId && activeProxyPort == slot.listener.port) {
      if (proxyReady) onReady()
      return
    }

    if (!applyProxyOverride(slot)) {
      onUnsupported()
    }
  }

  fun detach(view: T3TunnelWebView, environmentId: String?) {
    attachedStack.removeAll { it.view === view }
    if (environmentId != null) {
      hostsByEnv[environmentId]?.removeAll { it.get() == null || it.get() === view }
    }

    val remaining = attachedStack.lastOrNull()
    if (remaining != null) {
      if (activeProxyEnvId != remaining.environmentId) {
        for (host in attachedStack) {
          if (host.environmentId != remaining.environmentId) host.onSuspend()
        }
        BottegaTunnelWebViewPool.suspendOtherEnvironments(remaining.environmentId)
        val slot = getOrCreateSlot(remaining.view.context, remaining.environmentId)
        applyProxyOverride(slot)
      }
      return
    }

    pendingClearRunnable?.let { main.removeCallbacks(it) }
    val clear = Runnable {
      pendingClearRunnable = null
      if (attachedStack.isNotEmpty()) return@Runnable
      if (activeProxyEnvId != null) {
        runCatching { ProxyController.getInstance().clearProxyOverride({ it.run() }) {} }
      }
      activeProxyEnvId = null
      activeProxyPort = null
      proxyReady = false
    }
    pendingClearRunnable = clear
    main.postDelayed(clear, CLEAR_GRACE_MS)
  }

  fun lastFailure(environmentId: String?): TunnelFailure? {
    if (environmentId == null) return null
    return slots[environmentId]?.listener?.lastFailure
  }

  private val parkedClient = object : WebViewClient() {
    override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
      BottegaTunnelWebViewPool.dropRenderer(view)
      return true
    }

    override fun shouldInterceptRequest(
      view: WebView,
      request: WebResourceRequest
    ): WebResourceResponse? = interceptIfSuspended(false, request)

    override fun shouldOverrideUrlLoading(
      view: WebView,
      request: WebResourceRequest
    ): Boolean = true
  }

  /**
   * Stops in-flight loads and blocks per-WebView network traffic (including XHR, fetch, and
   * WebSockets) while another environment owns Android's app-wide ProxyController.
   */
  fun suspendWebView(webView: WebView?) {
    if (webView == null) return
    webView.stopLoading()
    runCatching { webView.settings.blockNetworkLoads = true }
    webView.onPause()
  }

  /**
   * Keeps an unowned pooled WebView guarded against loopback requests while sitting in the
   * handoff/grace pool; `resumeWebView` re-enables network loads once the next host's proxy is ready.
   */
  fun parkWebView(webView: WebView?, stopInFlight: Boolean) {
    if (webView == null) return
    if (stopInFlight) {
      suspendWebView(webView)
    } else {
      runCatching { webView.settings.blockNetworkLoads = true }
    }
    webView.webViewClient = parkedClient
  }

  /** Re-enables per-WebView network traffic once this environment's proxy override is active. */
  fun resumeWebView(webView: WebView?) {
    if (webView == null) return
    runCatching { webView.settings.blockNetworkLoads = false }
    webView.onResume()
  }

  /** Belt-and-suspenders IO-thread guard blocking loopback subresources while suspended. */
  fun interceptIfSuspended(
    proxied: Boolean,
    request: WebResourceRequest
  ): WebResourceResponse? {
    if (proxied) return null
    val host = request.url?.host?.lowercase()?.trim('[', ']') ?: return null
    val isLoopback = host == "localhost" || host.endsWith(".localhost") ||
      host == "::1" || host == "127.0.0.1" || host.startsWith("127.")
    if (!isLoopback) return null
    return WebResourceResponse(
      "text/plain",
      "utf-8",
      503,
      "Suspended",
      emptyMap(),
      ByteArrayInputStream(ByteArray(0))
    )
  }

  private fun applyProxyOverride(slot: EnvironmentSlot): Boolean {
    activeProxyEnvId = slot.environmentId
    activeProxyPort = slot.listener.port
    proxyReady = false

    val targetEnvId = slot.environmentId
    val targetPort = slot.listener.port
    val onSet = Runnable {
      main.post {
        if (activeProxyEnvId != targetEnvId || activeProxyPort != targetPort) return@post
        proxyReady = true
        // Deliver readiness to every currently attached host belonging to the active environment.
        val readyHosts = attachedStack.filter { it.environmentId == targetEnvId }
        for (host in readyHosts) {
          host.onReady()
        }
      }
    }

    // `*` loads everything directly; removing implicit rules routes loopback through the SOCKS listener.
    for (scheme in listOf("socks5", "socks")) {
      val config = ProxyConfig.Builder()
        .addProxyRule("$scheme://127.0.0.1:${slot.listener.port}")
        .addBypassRule("*")
        .removeImplicitRules()
        .build()
      val applied = runCatching {
        ProxyController.getInstance().setProxyOverride(config, { it.run() }, onSet)
      }
      if (applied.isSuccess) return true
    }
    return false
  }

  private fun getOrCreateSlot(context: Context, environmentId: String): EnvironmentSlot {
    slots[environmentId]?.let { return it }
    val muxClient = BottegaTunnelMuxClient()
    val assetCache = BottegaTunnelAssetCache.forContext(context)
    val listener = SocksListener(
      environmentId = environmentId,
      muxClient = muxClient,
      assetCache = assetCache
    ) {
      TunnelAccess.request { requestId ->
        main.post {
          val host = hostsByEnv[environmentId]?.lastOrNull { it.get() != null }?.get()
          if (host != null) {
            host.dispatchAccessRequest(requestId)
          } else {
            TunnelAccess.resolve(requestId, null)
          }
        }
      }
    }
    return EnvironmentSlot(environmentId, muxClient, listener).also { slots[environmentId] = it }
  }
}

// The JS thread can request a frame before the main thread processes an open and close.
// Order requests and commits even when the original surface is replaced before the frame.
internal class BottegaArtifactPresentation {
  companion object {
    private val sequence = AtomicLong()
    fun request(): Long = sequence.incrementAndGet()
  }

  private var committed = 0L
  private var route = ""
  private var active = false

  fun commit(routeKey: String, visible: Boolean) {
    committed = sequence.incrementAndGet()
    route = routeKey
    active = visible
  }

  fun canReveal(request: Long, routeKey: String) = !active && route == routeKey && request > committed
}

/** React owns interaction. Only the already mounted editor can be shown before it commits. */
internal class BottegaArtifactSurface(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), ReactPointerEventsView {
  val presentation = BottegaArtifactPresentation()
  private var preview: WebView? = null
  var routeKey = ""
  var active = false

  init {
    alpha = 0f
  }

  // Block both React hit testing and native WebView touches during the handoff. A tap
  // must not reach the workspace behind the editor or the still-paused page.
  override val pointerEvents: PointerEvents
    get() = when {
      active -> PointerEvents.AUTO
      alpha > 0f -> PointerEvents.BOX_ONLY
      else -> PointerEvents.NONE
    }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean =
    if (active) super.dispatchTouchEvent(event) else alpha > 0f

  fun reveal(view: WebView) {
    // Chromium drops the compositor frame when reparented while paused. Resume drawing
    // on tap, leaving network loads blocked until the owner has the correct proxy.
    preview = view
    alpha = 1f
    view.onResume()
    view.invalidate()
  }

  fun commitVisibility() {
    if (!active) preview?.takeIf { it.isAttachedToWindow }?.onPause()
    preview = null
    presentation.commit(routeKey, active)
    alpha = if (active) 1f else 0f
  }
}

/**
 * Main-thread pool enabling zero-reload Android `WebView` reparenting across split-column and
 * fullscreen routes with a 1.5s grace window after React destroys a view.
 */
internal object BottegaTunnelWebViewPool : ComponentCallbacks2 {
  private const val RELEASE_GRACE_MS = 1_500L

  data class AcquiredWebView(
    val webView: WebView,
    val propUrl: String?,
    val loading: Boolean
  )

  private class Entry(
    val environmentId: String,
    val webView: WebView,
    var propUrl: String?,
    var loading: Boolean,
    var owner: WeakReference<T3TunnelWebView>,
    var waitingHost: WeakReference<T3TunnelWebView>? = null,
    var releaseRunnable: Runnable? = null
  )

  private val main = Handler(Looper.getMainLooper())
  private val entries = mutableMapOf<String, Entry>()
  private var retained = emptySet<String>()

  fun revealArtifact(key: String, routeKey: String) {
    val request = BottegaArtifactPresentation.request()
    main.post {
      val entry = entries[key] ?: return@post
      val owner = entry.owner.get() ?: return@post
      val surface = generateSequence(owner.parent) { it.parent }
        .filterIsInstance<BottegaArtifactSurface>().firstOrNull() ?: return@post
      // Give React the next frame before drawing a non-interactive preview.
      Choreographer.getInstance().postFrameCallback {
        main.post draw@{
          if (!surface.presentation.canReveal(request, routeKey)) return@draw
          if (entries[key] !== entry || key !in retained || entry.loading) return@draw
          if (entry.owner.get() !== owner || !owner.parked || !owner.matchesArtifact(entry.webView)) return@draw
          if (entry.webView.parent !== owner || !entry.webView.isAttachedToWindow) return@draw
          if (generateSequence(owner.parent) { it.parent }.any { it === surface }) surface.reveal(entry.webView)
        }
      }
    }
  }

  fun retainArtifacts(keys: List<String>) {
    main.post {
      val next = keys.take(3).toSet()
      for (key in retained - next) {
        val owner = entries[key]?.owner?.get()
        if (owner == null || owner.parked) release(key)
      }
      retained = next
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) = Unit
  override fun onLowMemory() = retainArtifacts(emptyList())
  override fun onTrimMemory(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW && level != ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
      retainArtifacts(emptyList())
    }
  }

  fun dropRenderer(view: WebView) {
    val found = entries.entries.firstOrNull { it.value.webView === view }
    if (found != null) {
      found.value.releaseRunnable?.let { main.removeCallbacks(it) }
      entries.remove(found.key)
    }
    // A dead renderer cannot accept stopLoading, pause, or any other normal handoff calls.
    (view.parent as? ViewGroup)?.removeView(view)
    view.destroy()
  }

  fun acquire(
    sessionKey: String,
    environmentId: String,
    owner: T3TunnelWebView
  ): AcquiredWebView? {
    val entry = entries[sessionKey] ?: return null
    if (entry.environmentId != environmentId) return null
    // Preparing a hidden screen must never steal the editor from a visible route.
    if (owner.parked && entry.owner.get() != null && entry.owner.get() !== owner) {
      entry.waitingHost = WeakReference(owner)
      return null
    }
    if (entry.waitingHost?.get() === owner) entry.waitingHost = null
    entry.releaseRunnable?.let { main.removeCallbacks(it) }
    entry.releaseRunnable = null
    val previousOwner = entry.owner.get()
    if (previousOwner != null && previousOwner !== owner) {
      if (previousOwner.parked) entry.waitingHost = WeakReference(previousOwner)
      previousOwner.detachPooledWebViewForHandoff(stopInFlight = false)
    }
    // A native-stack exit transition can keep a disappearing child parented after removeView.
    // End the transition before reattaching. A view still owned by Android cannot be reused.
    (entry.webView.parent as? ViewGroup)?.let { parent ->
      parent.endViewTransition(entry.webView)
      parent.removeView(entry.webView)
    }
    if (entry.webView.parent != null) {
      release(sessionKey)
      return null
    }
    entry.owner = WeakReference(owner)
    return AcquiredWebView(
      webView = entry.webView,
      propUrl = entry.propUrl,
      loading = entry.loading
    )
  }

  fun register(
    sessionKey: String,
    environmentId: String,
    webView: WebView,
    propUrl: String?,
    owner: T3TunnelWebView
  ) {
    entries.remove(sessionKey)?.let { existing ->
      existing.releaseRunnable?.let { main.removeCallbacks(it) }
      existing.owner.get()?.detachPooledWebViewForHandoff()
      (existing.webView.parent as? ViewGroup)?.removeView(existing.webView)
      existing.webView.destroy()
    }
    entries[sessionKey] = Entry(
      environmentId = environmentId,
      webView = webView,
      propUrl = propUrl,
      loading = false,
      owner = WeakReference(owner)
    )
  }

  fun updateState(sessionKey: String, owner: T3TunnelWebView, propUrl: String?, loading: Boolean) {
    val entry = entries[sessionKey] ?: return
    if (entry.owner.get() !== owner) return
    entry.propUrl = propUrl
    entry.loading = loading
  }

  fun cancelPendingRelease(sessionKey: String, owner: T3TunnelWebView) {
    val entry = entries[sessionKey] ?: return
    if (entry.owner.get() !== owner) return
    entry.releaseRunnable?.let { main.removeCallbacks(it) }
    entry.releaseRunnable = null
  }

  fun scheduleRelease(sessionKey: String, owner: T3TunnelWebView) {
    val entry = entries[sessionKey] ?: return
    if (entry.waitingHost?.get() === owner) entry.waitingHost = null
    val currentOwner = entry.owner.get()
    if (currentOwner != null && currentOwner !== owner) {
      return
    }
    entry.releaseRunnable?.let { main.removeCallbacks(it) }
    // A parked renderer must not retain the screen and its React context.
    entry.owner.clear()
    entry.releaseRunnable = null
    if (sessionKey in retained && !entry.loading) {
      val waiting = entry.waitingHost?.get()
      if (waiting != null && waiting.parked && waiting.isAttachedToWindow) {
        waiting.ensureWebViewAttached(entry.environmentId)
      }
      return
    }
    val release = Runnable {
      if (entries[sessionKey] === entry && entry.owner.get() == null) release(sessionKey)
    }
    entry.releaseRunnable = release
    main.postDelayed(release, RELEASE_GRACE_MS)
  }

  fun suspendOtherEnvironments(activeEnvironmentId: String) {
    for (entry in entries.values) {
      if (entry.environmentId != activeEnvironmentId) {
        BottegaAndroidEnvironmentProxy.suspendWebView(entry.webView)
      }
    }
  }

  fun dispose(sessionKey: String) {
    main.post { release(sessionKey) }
  }

  private fun release(sessionKey: String) {
    val entry = entries.remove(sessionKey) ?: return
    entry.releaseRunnable?.let { main.removeCallbacks(it) }
    entry.owner.get()?.detachPooledWebViewForHandoff()
    (entry.webView.parent as? ViewGroup)?.let { parent ->
      parent.endViewTransition(entry.webView)
      parent.removeView(entry.webView)
    }
    if (entry.webView.parent == null) entry.webView.destroy()
  }
}

/**
 * Per-view pooling state machine held by `T3TunnelWebView` so the inherited Android view stays
 * minimal and delegates prop batching, live handoff acquisition, and grace release here.
 */
internal class BottegaTunnelWebViewHost {
  private var sessionKey: String? = null
  private var pendingEnvironmentId: String? = null
  var lastPropUrl: String? = null
    private set
  private var hasLoadedCurrentWebView = false
  private var propsCommitted = false
  var attachedToWindow = false
    private set

  var parked = false
    private set

  fun rendererGone(view: WebView, current: WebView?, bridge: BottegaTunnelPageBridge, onLost: (String) -> Unit): Boolean {
    if (view === current) {
      bridge.detach()
      onLost(lastPropUrl.orEmpty())
    }
    BottegaTunnelWebViewPool.dropRenderer(view)
    return true
  }

  fun setParked(value: Boolean, owner: T3TunnelWebView, environmentId: String?, view: WebView?) {
    if (value == parked) return
    parked = value
    val env = environmentId ?: return
    if (value) {
      owner.proxied = false
      view?.clearFocus()
      BottegaAndroidEnvironmentProxy.suspendWebView(view)
      BottegaAndroidEnvironmentProxy.detach(owner, env)
    } else if (attachedToWindow) {
      owner.ensureWebViewAttached(env)
      owner.attachProxy(env)
      afterPresentation(owner) { if (!parked) owner.report(null) }
    }
  }

  // Keep catalog work off the first visible frame, including on a slow GPU.
  private fun afterPresentation(view: View, presented: () -> Unit) {
    if (Build.VERSION.SDK_INT >= 29 && view.isHardwareAccelerated) {
      view.viewTreeObserver.registerFrameCommitCallback { presented() }
      view.invalidate()
    } else {
      view.postOnAnimation { view.postOnAnimation { presented() } }
    }
  }

  fun setSessionKey(key: String?) {
    sessionKey = key?.takeIf { it.isNotEmpty() }
  }

  fun deferInitialEnvironment(environmentId: String): Boolean {
    if (propsCommitted) return false
    pendingEnvironmentId = environmentId
    return true
  }

  fun commitProps(): String? {
    propsCommitted = true
    val next = pendingEnvironmentId
    pendingEnvironmentId = null
    return next
  }

  /**
   * Acquires an existing live WebView for `sessionKey` as a zero-reload handoff, keeping the live
   * page intact even if the incoming `url` prop reflects an in-page navigation.
   */
  fun acquireForHandoff(
    environmentId: String,
    incomingPropUrl: String?,
    owner: T3TunnelWebView
  ): BottegaTunnelWebViewPool.AcquiredWebView? {
    val key = sessionKey ?: return null
    val acquired = BottegaTunnelWebViewPool.acquire(key, environmentId, owner) ?: return null
    lastPropUrl = incomingPropUrl ?: acquired.propUrl
    hasLoadedCurrentWebView = true
    BottegaTunnelWebViewPool.updateState(key, owner, lastPropUrl, acquired.loading)
    return acquired
  }

  fun registerNew(
    environmentId: String,
    webView: WebView,
    propUrl: String?,
    owner: T3TunnelWebView
  ) {
    hasLoadedCurrentWebView = false
    val key = sessionKey ?: return
    BottegaTunnelWebViewPool.register(key, environmentId, webView, propUrl, owner)
  }

  fun reload(view: WebView?, environmentId: String?, reattach: (String) -> Unit) {
    if (view != null) return view.reload()
    // Reattaching loads the saved URL once, after selecting the environment's profile.
    if (environmentId != null && lastPropUrl != null) reattach(environmentId)
  }

  fun shouldSkipPropLoad(url: String): Boolean {
    if (sessionKey != null && hasLoadedCurrentWebView && url == lastPropUrl) return true
    recordExplicitLoad(url)
    return false
  }

  fun recordExplicitLoad(url: String) {
    lastPropUrl = url
    hasLoadedCurrentWebView = true
  }

  fun syncState(owner: T3TunnelWebView, loading: Boolean) {
    val key = sessionKey ?: return
    BottegaTunnelWebViewPool.updateState(key, owner, lastPropUrl, loading)
  }

  fun onAttached(owner: T3TunnelWebView) {
    attachedToWindow = true
    sessionKey?.let { BottegaTunnelWebViewPool.cancelPendingRelease(it, owner) }
  }

  /**
   * Detaching from window alone does not destroy a mounted React view (matching upstream Android
   * lifecycle); only release the shared proxy here, leaving WebView release to `handleDestroy`.
   */
  fun onDetached(owner: T3TunnelWebView, environmentId: String?) {
    attachedToWindow = false
    BottegaAndroidEnvironmentProxy.detach(owner, environmentId)
  }

  /** Returns true when pooled cleanup handled unmount (skipping immediate `webView.destroy()`). */
  fun handleDestroy(owner: T3TunnelWebView, environmentId: String?): Boolean {
    val key = sessionKey ?: return false
    BottegaAndroidEnvironmentProxy.detach(owner, environmentId)
    owner.detachPooledWebViewForHandoff(stopInFlight = true)
    BottegaTunnelWebViewPool.scheduleRelease(key, owner)
    return true
  }
}
