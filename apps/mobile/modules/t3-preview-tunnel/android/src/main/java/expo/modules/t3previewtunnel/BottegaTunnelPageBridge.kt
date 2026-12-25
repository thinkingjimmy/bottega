// [INPUT]: Android WebView instances, verified artifact shell URL (origin + exact /a/art_... path), dynamic injected JavaScript, and page-to-native message callbacks.
// [OUTPUT]: Main-frame origin- and exact-path-verified WebMessageListener and document-start + post-load script injector across pooled WebView handoffs.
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
 * Manages main-frame origin- and exact-artifact-path-verified `window.__bottegaBridge.postMessage(json)`
 * via AndroidX `WebMessageListener` (never falling back to `addJavascriptInterface`) plus
 * document-start injection so both the verified Shell and sibling-port loopback editor iframes
 * receive the self-verifying bridge script across pooled handoffs.
 */
internal class BottegaTunnelPageBridge {
  private data class ParsedShellTarget(
    val scheme: String,
    val host: String,
    val port: Int,
    val shellPath: String,
    val shellRules: Set<String>
  )

  private class WebViewSlot {
    @Volatile var owner: BottegaTunnelPageBridge? = null
    @Volatile var onMessage: ((String) -> Unit)? = null
    @Volatile var allowedTarget: ParsedShellTarget? = null
    var scriptHandler: ScriptHandler? = null
    var webMessageListenerBoundRules: Set<String> = emptySet()
  }

  private var injectedJavaScript: String? = null
  private var allowedTarget: ParsedShellTarget? = null
  private var attachedWebView: WebView? = null

  fun setInjectedJavaScript(script: String?, webView: WebView?) {
    val normalized = script?.takeIf { it.isNotEmpty() }
    if (normalized == injectedJavaScript) return
    injectedJavaScript = normalized
    val target = webView ?: return
    syncBridgeBindings(target)
    evaluateCurrentScript(target)
  }

  fun setAllowedOrigin(originOrUrl: String?, webView: WebView?) {
    val parsed = parseShellTarget(originOrUrl)
    if (parsed == allowedTarget) return
    allowedTarget = parsed
    val target = webView ?: return
    syncBridgeBindings(target)
    evaluateCurrentScript(target)
  }

  fun attach(webView: WebView, onMessage: (String) -> Unit) {
    val slot = slots.getOrPut(webView) { WebViewSlot() }
    slot.owner = this
    slot.onMessage = onMessage
    slot.allowedTarget = allowedTarget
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
      slot.allowedTarget = null
      // The listener belongs to the loaded document. It cannot deliver while the slot has no owner.
      removeDocumentStartScript(slot)
    }
  }

  fun matchesArtifact(view: WebView): Boolean =
    attachedWebView === view && allowedTarget?.let { matchesShellTarget(view.url, it) } == true

  fun onPageFinished(webView: WebView) {
    evaluateCurrentScript(webView)
  }

  fun evaluateJavaScript(script: String, webView: WebView?) {
    val target = webView ?: return
    val allowed = allowedTarget ?: return
    if (target !== attachedWebView) return
    if (!matchesShellTarget(target.url, allowed)) return
    target.evaluateJavascript(script, null)
  }

  private fun syncBridgeBindings(webView: WebView) {
    val slot = slots[webView] ?: return
    if (slot.owner !== this) return
    slot.allowedTarget = allowedTarget
    syncWebMessageListener(webView, slot)
    syncDocumentStartScript(webView, slot)
  }

  private fun syncWebMessageListener(webView: WebView, slot: WebViewSlot) {
    // Never fall back to addJavascriptInterface: only WebMessageListener exposes the sender frame origin.
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
    val nextRules = allowedTarget?.shellRules ?: emptySet()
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
        val currentTarget = slot.allowedTarget ?: return@addWebMessageListener
        if (view !== currentOwner.attachedWebView) return@addWebMessageListener
        if (!matchesOrigin(sourceOrigin, currentTarget)) return@addWebMessageListener
        if (!matchesShellTarget(view.url, currentTarget)) return@addWebMessageListener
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
    if (allowedTarget == null) return
    // AndroidX origin rules do not support port wildcards (`:*`), and sibling-port loopback editor
    // iframes run on an ephemeral port. Use `"*"` for document-start delivery; the injected script
    // immediately exits unless the frame matches the exact verified Shell URL or a loopback editor
    // mount, while the native WebMessageListener stays strictly scoped to exact `shellRules`.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      slot.scriptHandler = runCatching {
        WebViewCompat.addDocumentStartJavaScript(webView, script, DOCUMENT_START_ALL_ORIGINS)
      }.getOrNull()
    }
  }

  private fun removeDocumentStartScript(slot: WebViewSlot) {
    runCatching { slot.scriptHandler?.remove() }
    slot.scriptHandler = null
  }

  private fun evaluateCurrentScript(webView: WebView) {
    val script = injectedJavaScript ?: return
    val allowed = allowedTarget ?: return
    if (!matchesShellTarget(webView.url, allowed)) return
    webView.evaluateJavascript(script, null)
  }

  private companion object {
    const val INTERFACE_NAME = "__bottegaBridge"
    val DOCUMENT_START_ALL_ORIGINS = setOf("*")
    val SHELL_PATH_REGEX = Regex("^/a/art_[0-9a-z]{10,40}$")
    val slots = WeakHashMap<WebView, WebViewSlot>()

    fun effectivePort(scheme: String, port: Int): Int =
      if (port > 0) port else if (scheme == "https") 443 else 80

    fun isLoopbackHost(host: String): Boolean =
      host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]"

    fun normalizeShellPath(rawPath: String?): String? {
      if (rawPath.isNullOrEmpty()) return null
      val trimmed = if (rawPath.length > 1 && rawPath.endsWith("/")) {
        rawPath.dropLast(1)
      } else {
        rawPath
      }
      return trimmed.takeIf { SHELL_PATH_REGEX.matches(it) }
    }

    fun parseShellTarget(raw: String?): ParsedShellTarget? {
      if (raw.isNullOrEmpty()) return null
      val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return null
      val scheme = uri.scheme?.lowercase() ?: return null
      if (scheme != "http" && scheme != "https") return null
      val host = uri.host?.lowercase() ?: return null
      val shellPath = normalizeShellPath(uri.path) ?: return null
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
      return ParsedShellTarget(
        scheme = scheme,
        host = host,
        port = port,
        shellPath = shellPath,
        shellRules = shellRules
      )
    }

    fun matchesOrigin(uri: Uri?, allowed: ParsedShellTarget): Boolean {
      if (uri == null) return false
      val scheme = uri.scheme?.lowercase() ?: return false
      val host = uri.host?.lowercase() ?: return false
      if (scheme != allowed.scheme) return false
      if (effectivePort(scheme, uri.port) != allowed.port) return false
      if (host == allowed.host) return true
      return isLoopbackHost(host) && isLoopbackHost(allowed.host)
    }

    fun matchesShellTarget(rawUrl: String?, allowed: ParsedShellTarget): Boolean {
      if (rawUrl.isNullOrEmpty()) return false
      val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return false
      if (!matchesOrigin(uri, allowed)) return false
      return normalizeShellPath(uri.path) == allowed.shellPath
    }
  }
}
