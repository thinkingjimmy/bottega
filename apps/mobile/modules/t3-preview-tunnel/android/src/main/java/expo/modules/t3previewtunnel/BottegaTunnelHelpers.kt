// [INPUT]: OkHttp WebSocket connections and environment preview tunnel access credentials.
// [OUTPUT]: High-concurrency OkHttp client (32 concurrent per host) and native ticket/capability cache.
// [POS]: Bottega helpers shared by the Android preview tunnel SOCKS listener, mux client, and webview.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import okhttp3.Dispatcher
import okhttp3.OkHttpClient

/**
 * Shared OkHttp client with raised per-host concurrency so WebSocket upgrades and fallback
 * connections do not queue behind OkHttp's default 5-per-host limit.
 */
internal object BottegaTunnelHttpClient {
  val shared: OkHttpClient = OkHttpClient.Builder()
    .dispatcher(
      Dispatcher().apply {
        maxRequests = 128
        maxRequestsPerHost = 32
      }
    )
    .readTimeout(0, TimeUnit.MILLISECONDS)
    .build()
}

/**
 * Caches each environment's ticketed preview tunnel URL, expiry timestamp, and mux capability
 * in native memory so SOCKS connections skip per-socket main-thread -> JS bridge round-trips.
 */
internal object BottegaTunnelAccessCache {
  data class Entry(
    val url: String,
    val expiresAtMs: Long,
    val muxSupported: Boolean
  )

  private const val REFRESH_MARGIN_MS = 30_000L

  private val entries = ConcurrentHashMap<String, Entry>()
  private val muxCapabilities = ConcurrentHashMap<String, Boolean>()

  fun update(environmentId: String, url: String?, expiresAtMs: Double, muxSupported: Boolean) {
    muxCapabilities[environmentId] = muxSupported
    val expires = expiresAtMs.toLong()
    if (!url.isNullOrEmpty() && expires > 0L) {
      entries[environmentId] = Entry(
        url = url,
        expiresAtMs = expires,
        muxSupported = muxSupported
      )
    } else {
      entries.remove(environmentId)
    }
  }

  fun validEntry(environmentId: String, nowMs: Long = System.currentTimeMillis()): Entry? {
    val entry = entries[environmentId] ?: return null
    return if (entry.expiresAtMs - nowMs > REFRESH_MARGIN_MS) entry else null
  }

  fun muxSupported(environmentId: String): Boolean? = muxCapabilities[environmentId]

  fun invalidate(environmentId: String) {
    entries.remove(environmentId)
  }
}
