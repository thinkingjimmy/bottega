// [INPUT]: Android WebView instances, verified artifact shell origin, dynamic injected JavaScript, and page-to-native message callbacks.
// [OUTPUT]: Main-frame origin-verified WebMessageListener and shell/editor document-start + post-load script injector across pooled WebView handoffs.
// [POS]: Encapsulates Android script injection and verified bidirectional page messaging so inherited T3TunnelWebView.kt stays minimal.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import android.net.Uri
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.WeakHashMap

/**
 * Manages main-frame origin-verified `window.__bottegaBridge.postMessage(json)` via AndroidX
 * `WebMessageListener` (rejecting any bridge without Chromium sender-origin verification) plus
 * document-start injection for the verified Shell and loopback editor iframes across pooled handoffs.
 */
internal class BottegaTunnelPageBridge {
  private data class ParsedOrigin(
    val scheme: String,
    val host: String,
    val port: Int,
    val shellRules: Set<String>,
    val documentStartRules: Set<String>
  )

  private class WebViewSlot {
    @Volatile var owner: BottegaTunnelPageBridge? = null
    @Volatile var onMessage: ((String) -> Unit)? = null
    @Volatile var allowedOrigin: ParsedOrigin? = null
    var scriptHandler: ScriptHandler? = null
    var webMessageListenerBoundRules: Set<String> = emptySet()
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

  fun attach(webView: WebView, onMessage: (String) -> Unit) {
    val slot = slots.getOrPut(webView) { WebViewSlot() }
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
    if (target !== attachedWebView) return
    if (!matchesOrigin(target.url, origin) || !isAllowedShellPath(target.url)) return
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
    // Never fall back to addJavascriptInterface: only WebMessageListener exposes the sender frame origin.
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
    val nextRules = allowedOrigin?.shellRules ?: emptySet()
    if (nextRules == slot.webMessageListenerBoundRules) return
    removeWebMessageListener(webView, slot)
    if (nextRules.isEmpty()) return
    runCatching {
      WebViewCompat.addWebMessageListener(
        webView,
        INTERFACE_NAME,
        nextRules
      ) { view, message, sourceOrigin, isMainFrame, _ ->
        if (!isMainFrame) return@addWebMessageListener
        val text = message.data ?: return@addWebMessageListener
        val currentOwner = slot.owner ?: return@addWebMessageListener
        val currentOrigin = slot.allowedOrigin ?: return@addWebMessageListener
        if (currentOwner !== this || view !== attachedWebView) return@addWebMessageListener
        if (!matchesOrigin(sourceOrigin, currentOrigin)) return@addWebMessageListener
        if (!matchesOrigin(view.url, currentOrigin) || !isAllowedShellPath(view.url)) {
          return@addWebMessageListener
        }
        slot.onMessage?.invoke(text)
      }
      slot.webMessageListenerBoundRules = nextRules
    }
  }

  private fun removeWebMessageListener(webView: WebView, slot: WebViewSlot) {
    if (slot.webMessageListenerBoundRules.isEmpty()) return
    runCatching { WebViewCompat.removeWebMessageListener(webView, INTERFACE_NAME) }
    slot.webMessageListenerBoundRules = emptySet()
  }

  private fun syncDocumentStartScript(webView: WebView, slot: WebViewSlot) {
    removeDocumentStartScript(slot)
    val script = injectedJavaScript ?: return
    val rules = allowedOrigin?.documentStartRules ?: return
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
    if (!matchesOrigin(webView.url, origin) || !isAllowedShellPath(webView.url)) return
    webView.evaluateJavascript(script, null)
  }

  private companion object {
    const val INTERFACE_NAME = "__bottegaBridge"
    val SHELL_PATH_REGEX = Regex("^/a/art_[0-9a-z]{10,40}/?$")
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
      val shellRules = if (isLoopbackHost(host)) {
        setOf("$scheme://127.0.0.1$portSuffix", "$scheme://localhost$portSuffix")
      } else {
        setOf("$scheme://$host$portSuffix")
      }
      // Editor iframes run on a sibling loopback port; the injected script self-verifies the
      // Shell or verified editor mount path before activating, while native messages remain
      // locked to the exact Shell main frame.
      val documentStartRules = if (isLoopbackHost(host)) {
        shellRules + setOf("http://127.0.0.1:*", "http://localhost:*")
      } else {
        shellRules
      }
      return ParsedOrigin(
        scheme = scheme,
        host = host,
        port = port,
        shellRules = shellRules,
        documentStartRules = documentStartRules
      )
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
