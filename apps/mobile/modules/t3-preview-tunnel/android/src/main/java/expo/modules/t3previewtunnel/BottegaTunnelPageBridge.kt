// [INPUT]: Android WebView instances, dynamic injected JavaScript strings, and page-to-native message callbacks.
// [OUTPUT]: Main-thread JavascriptInterface bridge and document-start / post-load script injector supporting pooled WebView handoffs.
// [POS]: Encapsulates Android script injection and bidirectional page messaging so inherited T3TunnelWebView.kt stays minimal.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.WeakHashMap

/**
 * Manages `window.__bottegaBridge.postMessage(json)` plus document-start (when supported by
 * AndroidX WebKit) and post-load `evaluateJavascript` injection across pooled `WebView` handoffs.
 */
internal class BottegaTunnelPageBridge {
  private class WebViewSlot {
    @Volatile var owner: BottegaTunnelPageBridge? = null
    @Volatile var onMessage: ((String) -> Unit)? = null
    var scriptHandler: ScriptHandler? = null
    val jsInterface = object {
      @JavascriptInterface
      fun postMessage(payload: String?) {
        val text = payload ?: return
        val callback = onMessage ?: return
        main.post { callback(text) }
      }
    }
  }

  private var injectedJavaScript: String? = null
  private var attachedWebView: WebView? = null

  fun setInjectedJavaScript(script: String?, webView: WebView?) {
    val normalized = script?.takeIf { it.isNotEmpty() }
    if (normalized == injectedJavaScript) return
    injectedJavaScript = normalized
    val target = webView ?: return
    syncDocumentStartScript(target)
    evaluateCurrentScript(target)
  }

  @SuppressLint("JavascriptInterface")
  fun attach(webView: WebView, onMessage: (String) -> Unit) {
    val existing = slots[webView]
    val slot = if (existing != null) {
      existing
    } else {
      WebViewSlot().also {
        webView.addJavascriptInterface(it.jsInterface, INTERFACE_NAME)
        slots[webView] = it
      }
    }
    slot.owner = this
    slot.onMessage = onMessage
    attachedWebView = webView
    syncDocumentStartScript(webView)
    evaluateCurrentScript(webView)
  }

  fun detach() {
    val webView = attachedWebView
    attachedWebView = null
    val slot = webView?.let { slots[it] } ?: return
    if (slot.owner === this) {
      slot.onMessage = null
      slot.owner = null
    }
  }

  fun onPageFinished(webView: WebView) {
    evaluateCurrentScript(webView)
  }

  private fun syncDocumentStartScript(webView: WebView) {
    val slot = slots[webView] ?: return
    runCatching { slot.scriptHandler?.remove() }
    slot.scriptHandler = null
    val script = injectedJavaScript ?: return
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      slot.scriptHandler = runCatching {
        WebViewCompat.addDocumentStartJavaScript(webView, script, setOf("*"))
      }.getOrNull()
    }
  }

  private fun evaluateCurrentScript(webView: WebView) {
    val script = injectedJavaScript ?: return
    webView.evaluateJavascript(script, null)
  }

  private companion object {
    const val INTERFACE_NAME = "__bottegaBridge"
    val main = Handler(Looper.getMainLooper())
    val slots = WeakHashMap<WebView, WebViewSlot>()
  }
}
