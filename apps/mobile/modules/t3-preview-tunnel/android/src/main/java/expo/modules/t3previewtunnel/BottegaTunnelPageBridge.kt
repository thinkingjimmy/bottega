// [INPUT]: Android WebView instances, verified artifact origin, dynamic injected JavaScript, and page-to-native message callbacks.
// [OUTPUT]: Origin-verified WebMessageListener (with guarded fallback) and document-start / post-load script injector across pooled WebView handoffs.
// [POS]: Encapsulates Android script injection and verified bidirectional page messaging so inherited T3TunnelWebView.kt stays minimal.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.WeakHashMap

/**
 * Manages origin-scoped `window.__bottegaBridge.postMessage(json)` via AndroidX
 * `WebMessageListener` (restricting sender origins at the Chromium boundary) plus document-start
 * and post-load `evaluateJavascript` injection across pooled `WebView` handoffs.
 */
internal class BottegaTunnelPageBridge {
  private data class ParsedOrigin(
    val scheme: String,
    val host: String,
    val port: Int,
    val rules: Set<String>
  )

  private class WebViewSlot(val usesWebMessageListener: Boolean) {
    @Volatile var owner: BottegaTunnelPageBridge? = null
    @Volatile var onMessage: ((String) -> Unit)? = null
    @Volatile var allowedOrigin: ParsedOrigin? = null
    var scriptHandler: ScriptHandler? = null
    var webMessageListenerBoundRules: Set<String> = emptySet()
    val fallbackJsInterface = object {
      @JavascriptInterface
      fun postMessage(payload: String?) {
        val text = payload ?: return
        main.post {
          val bridge = owner ?: return@post
          val webView = bridge.attachedWebView ?: return@post
          val origin = allowedOrigin ?: return@post
          if (!matchesOrigin(webView.url, origin) || !isAllowedShellPath(webView.url)) return@post
          onMessage?.invoke(text)
        }
      }
    }
  }

  private var injectedJavaScript: String? = null
  private var allowedOrigin: ParsedOrigin? = null
  private var attachedWebView: WebView? = null

  fun setInjectedJavaScript(script: String?, webView: WebView?) {
    val normalized = script?.takeIf { it.isNotEmpty() }
    if (normalized == injectedJavaScript) return
    injectedJavaScript = normalized
    val target = webView ?: return
    syncBridgeBindings(target)
    evaluateCurrentScript(target)
  }

  fun setAllowedOrigin(origin: String?, webView: WebView?) {
    val parsed = parseOrigin(origin)
    if (parsed == allowedOrigin) return
    allowedOrigin = parsed
    val target = webView ?: return
    syncBridgeBindings(target)
    evaluateCurrentScript(target)
  }

  @SuppressLint("JavascriptInterface")
  fun attach(webView: WebView, onMessage: (String) -> Unit) {
    val supportsWebMessage = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    val existing = slots[webView]
    val slot = if (existing != null) {
      existing
    } else {
      WebViewSlot(usesWebMessageListener = supportsWebMessage).also {
        if (!supportsWebMessage) {
          webView.addJavascriptInterface(it.fallbackJsInterface, INTERFACE_NAME)
        }
        slots[webView] = it
      }
    }
    slot.owner = this
    slot.onMessage = onMessage
    slot.allowedOrigin = allowedOrigin
    attachedWebView = webView
    syncBridgeBindings(webView)
    evaluateCurrentScript(webView)
  }

  fun detach() {
    val webView = attachedWebView
    attachedWebView = null
    val slot = webView?.let { slots[it] } ?: return
    if (slot.owner === this) {
      slot.onMessage = null
      slot.owner = null
      slot.allowedOrigin = null
      removeWebMessageListener(webView, slot)
      removeDocumentStartScript(slot)
    }
  }

  fun onPageFinished(webView: WebView) {
    evaluateCurrentScript(webView)
  }

  fun evaluateJavaScript(script: String, webView: WebView?) {
    val target = webView ?: return
    val origin = allowedOrigin ?: return
    if (target !== attachedWebView || !matchesOrigin(target.url, origin)) return
    target.evaluateJavascript(script, null)
  }

  private fun syncBridgeBindings(webView: WebView) {
    val slot = slots[webView] ?: return
    if (slot.owner !== this) return
    slot.allowedOrigin = allowedOrigin
    syncWebMessageListener(webView, slot)
    syncDocumentStartScript(webView, slot)
  }

  private fun syncWebMessageListener(webView: WebView, slot: WebViewSlot) {
    if (!slot.usesWebMessageListener) return
    val nextRules = allowedOrigin?.rules ?: emptySet()
    if (nextRules == slot.webMessageListenerBoundRules) return
    removeWebMessageListener(webView, slot)
    if (nextRules.isEmpty()) return
    runCatching {
      WebViewCompat.addWebMessageListener(
        webView,
        INTERFACE_NAME,
        nextRules
      ) { view, message, sourceOrigin, _, _ ->
        val text = message.data ?: return@addWebMessageListener
        val currentOwner = slot.owner ?: return@addWebMessageListener
        val currentOrigin = slot.allowedOrigin ?: return@addWebMessageListener
        if (currentOwner !== this || view !== attachedWebView) return@addWebMessageListener
        if (!matchesOrigin(sourceOrigin, currentOrigin)) return@addWebMessageListener
        if (!matchesOrigin(view.url, currentOrigin)) return@addWebMessageListener
        slot.onMessage?.invoke(text)
      }
      slot.webMessageListenerBoundRules = nextRules
    }
  }

  private fun removeWebMessageListener(webView: WebView, slot: WebViewSlot) {
    if (!slot.usesWebMessageListener || slot.webMessageListenerBoundRules.isEmpty()) return
    runCatching { WebViewCompat.removeWebMessageListener(webView, INTERFACE_NAME) }
    slot.webMessageListenerBoundRules = emptySet()
  }

  private fun syncDocumentStartScript(webView: WebView, slot: WebViewSlot) {
    removeDocumentStartScript(slot)
    val script = injectedJavaScript ?: return
    val rules = allowedOrigin?.rules ?: return
    if (rules.isEmpty()) return
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      slot.scriptHandler = runCatching {
        WebViewCompat.addDocumentStartJavaScript(webView, script, rules)
      }.getOrNull()
    }
  }

  private fun removeDocumentStartScript(slot: WebViewSlot) {
    runCatching { slot.scriptHandler?.remove() }
    slot.scriptHandler = null
  }

  private fun evaluateCurrentScript(webView: WebView) {
    val script = injectedJavaScript ?: return
    val origin = allowedOrigin ?: return
    if (!matchesOrigin(webView.url, origin)) return
    webView.evaluateJavascript(script, null)
  }

  private companion object {
    const val INTERFACE_NAME = "__bottegaBridge"
    val SHELL_PATH_REGEX = Regex("^/a/art_[0-9a-z]{10,40}/?$")
    val main = Handler(Looper.getMainLooper())
    val slots = WeakHashMap<WebView, WebViewSlot>()

    fun effectivePort(scheme: String, port: Int): Int =
      if (port > 0) port else if (scheme == "https") 443 else 80

    fun isLoopbackHost(host: String): Boolean =
      host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]"

    fun parseOrigin(raw: String?): ParsedOrigin? {
      if (raw.isNullOrEmpty()) return null
      val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return null
      val scheme = uri.scheme?.lowercase() ?: return null
      if (scheme != "http" && scheme != "https") return null
      val host = uri.host?.lowercase() ?: return null
      val port = effectivePort(scheme, uri.port)
      val portSuffix = if ((scheme == "http" && port == 80) || (scheme == "https" && port == 443)) {
        ""
      } else {
        ":$port"
      }
      val rules = if (isLoopbackHost(host)) {
        setOf("$scheme://127.0.0.1$portSuffix", "$scheme://localhost$portSuffix")
      } else {
        setOf("$scheme://$host$portSuffix")
      }
      return ParsedOrigin(scheme = scheme, host = host, port = port, rules = rules)
    }

    fun matchesOrigin(rawUrl: String?, allowed: ParsedOrigin): Boolean {
      if (rawUrl.isNullOrEmpty()) return false
      val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return false
      return matchesOrigin(uri, allowed)
    }

    fun matchesOrigin(uri: Uri?, allowed: ParsedOrigin): Boolean {
      if (uri == null) return false
      val scheme = uri.scheme?.lowercase() ?: return false
      val host = uri.host?.lowercase() ?: return false
      if (scheme != allowed.scheme) return false
      if (effectivePort(scheme, uri.port) != allowed.port) return false
      if (host == allowed.host) return true
      return isLoopbackHost(host) && isLoopbackHost(allowed.host)
    }

    fun isAllowedShellPath(rawUrl: String?): Boolean {
      if (rawUrl.isNullOrEmpty()) return false
      val path = runCatching { Uri.parse(rawUrl).path }.getOrNull() ?: return false
      return SHELL_PATH_REGEX.matches(path)
    }
  }
}
