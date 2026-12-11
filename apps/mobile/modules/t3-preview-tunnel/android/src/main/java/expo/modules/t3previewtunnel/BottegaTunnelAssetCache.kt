// [INPUT]: Plain HTTP GET requests for immutable Open Artifact static bundles and their raw HTTP/1.1 responses.
// [OUTPUT]: Port-agnostic persistent disk cache (scoped per environmentId, bounded LRU), SHA-256 digest validation for derived Bottega bundles, and sanitized-header HTTP response builder.
// [POS]: Serves verified Open Artifact Shell and Editor JS/CSS/WASM/font bundles locally in <1ms across app and host restarts on Android without allowing unrelated services to poison or inject headers.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import android.content.Context
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Persistent, port-agnostic disk cache for verified immutable `/_open-artifacts/.../assets/...`
 * (and legacy `/_open-artifact/.../assets/...`) HTTP responses. Only server-verified Open Artifact
 * ports may read or write this cache.
 */
internal class BottegaTunnelAssetCache(private val directory: File) {
  data class ParsedRequestHead(
    val method: String,
    val path: String,
    val headerEnd: Int,
    val wantsClose: Boolean,
    val hasRangeOrUpgrade: Boolean
  )

  private val ioExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "bottega-preview-asset-cache").apply { isDaemon = true }
  }
  private val memoryLock = Any()
  private val memoryHits = LinkedHashMap<String, ByteArray>(32, 0.75f, true)
  private var memoryBytes = 0

  init {
    directory.mkdirs()
  }

  fun lookup(environmentId: String, path: String): ByteArray? {
    val key = cacheKey(environmentId, path)
    synchronized(memoryLock) {
      memoryHits[key]?.let { return it }
    }
    val file = File(directory, key)
    if (!file.isFile) return null
    val bytes = runCatching { file.readBytes() }.getOrNull()
    if (bytes == null || bytes.isEmpty()) return null
    ioExecutor.execute {
      runCatching { file.setLastModified(System.currentTimeMillis()) }
    }
    rememberInMemory(key, bytes)
    return bytes
  }

  fun store(environmentId: String, path: String, responseData: ByteArray) {
    if (responseData.isEmpty() || responseData.size > MAX_ENTRY_BYTES) return
    val key = cacheKey(environmentId, path)
    rememberInMemory(key, responseData)
    val target = File(directory, key)
    ioExecutor.execute {
      runCatching {
        directory.mkdirs()
        val tmp = File(directory, "$key.${UUID.randomUUID()}.tmp")
        tmp.writeBytes(responseData)
        if (target.exists()) target.delete()
        if (!tmp.renameTo(target)) {
          tmp.copyTo(target, overwrite = true)
          tmp.delete()
        }
        pruneIfNeeded(directory)
      }
    }
  }

  private fun rememberInMemory(key: String, data: ByteArray) {
    if (data.size > MAX_MEMORY_ENTRY_BYTES) return
    synchronized(memoryLock) {
      if (memoryHits.containsKey(key)) return
      val iterator = memoryHits.entries.iterator()
      while (memoryBytes + data.size > MAX_MEMORY_BYTES && iterator.hasNext()) {
        val evicted = iterator.next()
        memoryBytes -= evicted.value.size
        iterator.remove()
      }
      memoryHits[key] = data
      memoryBytes += data.size
    }
  }

  companion object {
    const val MAX_ENTRY_BYTES = 20 * 1024 * 1024
    private const val MAX_DISK_BYTES = 80L * 1024 * 1024
    private const val MAX_MEMORY_BYTES = 12 * 1024 * 1024
    private const val MAX_MEMORY_ENTRY_BYTES = 4 * 1024 * 1024

    private val EDITOR_TYPES = setOf(
      "design", "docs", "slides", "sheets", "whiteboard", "data", "motion", "design-system"
    )

    @Volatile private var sharedInstance: BottegaTunnelAssetCache? = null

    fun forContext(context: Context): BottegaTunnelAssetCache {
      sharedInstance?.let { return it }
      return synchronized(this) {
        sharedInstance ?: BottegaTunnelAssetCache(
          File(context.applicationContext.cacheDir, "t3-preview-asset-cache")
        ).also { sharedInstance = it }
      }
    }

    fun isCacheableAssetPath(path: String): Boolean {
      return (path.startsWith("/_open-artifacts/") || path.startsWith("/_open-artifact/")) &&
        !path.contains("..") &&
        !path.contains("?") &&
        path.contains("/assets/")
    }

    /**
     * Extracts the expected 64-hex lowercase SHA-256 digest from Bottega's derived shell/editor
     * bundle names (`bottega-<kind>-<64-hex>.js`), or `null` for other asset paths.
     */
    fun contentHashedBottegaDigest(path: String): String? {
      if (!isCacheableAssetPath(path)) return null
      val filename = path.substringAfterLast('/')
      if (!filename.startsWith("bottega-") || !filename.endsWith(".js")) return null
      val stem = filename.dropLast(3)
      val dash = stem.lastIndexOf('-')
      if (dash < 0) return null
      val digest = stem.substring(dash + 1)
      return if (digest.length == 64 && digest.all { (it in '0'..'9') || (it in 'a'..'f') }) {
        digest
      } else {
        null
      }
    }

    fun isArtifactHtmlEntryPath(path: String): Boolean {
      val clean = path.substringBefore('?')
      if (clean.startsWith("/a/art_") && !clean.removePrefix("/a/").contains('/')) {
        return true
      }
      val parts = clean.split('/').filter { it.isNotEmpty() }
      if (parts.size == 2 && parts[1].length == 32 && parts[1].all { it.isHexDigit() }) {
        return parts[0] in EDITOR_TYPES
      }
      return false
    }

    fun parseRequestHead(buffer: ByteArray, length: Int): ParsedRequestHead? {
      val sep = indexOfHeaderEnd(buffer, length)
      if (sep < 0) return null
      val headerText = String(buffer, 0, sep, Charsets.UTF_8)
      val lines = headerText.split("\r\n")
      val requestLine = lines.firstOrNull() ?: return null
      val tokens = requestLine.split(' ')
      if (tokens.size < 3) return null
      val method = tokens[0]
      val path = tokens[1]
      var wantsClose = tokens[2] == "HTTP/1.0"
      var hasRangeOrUpgrade = false
      for (i in 1 until lines.size) {
        val lower = lines[i].lowercase()
        if (lower.startsWith("connection:")) {
          if (lower.contains("close")) wantsClose = true
          if (lower.contains("upgrade")) hasRangeOrUpgrade = true
        } else if (lower.startsWith("range:") || lower.startsWith("upgrade:")) {
          hasRangeOrUpgrade = true
        }
      }
      return ParsedRequestHead(
        method = method,
        path = path,
        headerEnd = sep + 4,
        wantsClose = wantsClose,
        hasRangeOrUpgrade = hasRangeOrUpgrade
      )
    }

    fun withConnectionClose(requestData: ByteArray, length: Int, headerEnd: Int): ByteArray {
      val head = String(requestData, 0, headerEnd - 4, Charsets.UTF_8)
      val lines = head.split("\r\n").toMutableList()
      var replaced = false
      for (i in 1 until lines.size) {
        if (lines[i].lowercase().startsWith("connection:")) {
          lines[i] = "Connection: close"
          replaced = true
        }
      }
      if (!replaced) lines.add("Connection: close")
      val rewrittenHead = (lines.joinToString("\r\n") + "\r\n\r\n").toByteArray(Charsets.UTF_8)
      val tailLen = (length - headerEnd).coerceAtLeast(0)
      if (tailLen == 0) return rewrittenHead
      return ByteArray(rewrittenHead.size + tailLen).also { out ->
        System.arraycopy(rewrittenHead, 0, out, 0, rewrittenHead.size)
        System.arraycopy(requestData, headerEnd, out, rewrittenHead.size, tailLen)
      }
    }

    fun responseForClient(cached: ByteArray, closeAfter: Boolean): ByteArray {
      val sep = indexOfHeaderEnd(cached, cached.size)
      if (sep < 0) return cached
      val desiredConnection = if (closeAfter) "Connection: close" else "Connection: keep-alive"
      val head = String(cached, 0, sep, Charsets.UTF_8)
      val lines = head.split("\r\n").toMutableList()
      var replacedConnection = false
      for (i in 1 until lines.size) {
        if (lines[i].lowercase().startsWith("connection:")) {
          lines[i] = desiredConnection
          replacedConnection = true
        }
      }
      if (!replacedConnection) lines.add(desiredConnection)
      val headBytes = (lines.joinToString("\r\n") + "\r\n\r\n").toByteArray(Charsets.UTF_8)
      val bodyOffset = sep + 4
      val bodyLen = cached.size - bodyOffset
      return ByteArray(headBytes.size + bodyLen).also { out ->
        System.arraycopy(headBytes, 0, out, 0, headBytes.size)
        System.arraycopy(cached, bodyOffset, out, headBytes.size, bodyLen)
      }
    }

    internal fun sha256Hex(bytes: ByteArray, offset: Int = 0, length: Int = bytes.size): String {
      val digest = MessageDigest.getInstance("SHA-256").apply {
        update(bytes, offset, length)
      }.digest()
      val chars = CharArray(digest.size * 2)
      val hex = "0123456789abcdef"
      for (i in digest.indices) {
        val v = digest[i].toInt() and 0xff
        chars[i * 2] = hex[v ushr 4]
        chars[i * 2 + 1] = hex[v and 0x0f]
      }
      return String(chars)
    }

    internal fun indexOfHeaderEnd(buffer: ByteArray, length: Int): Int {
      var i = 0
      val limit = length - 4
      while (i <= limit) {
        if (
          buffer[i] == 0x0d.toByte() &&
          buffer[i + 1] == 0x0a.toByte() &&
          buffer[i + 2] == 0x0d.toByte() &&
          buffer[i + 3] == 0x0a.toByte()
        ) {
          return i
        }
        i += 1
      }
      return -1
    }

    private fun cacheKey(environmentId: String, path: String): String {
      return sha256Hex("$environmentId\u0000$path".toByteArray(Charsets.UTF_8))
    }

    private fun pruneIfNeeded(directory: File) {
      val files = directory.listFiles()?.filter { it.isFile && !it.name.endsWith(".tmp") } ?: return
      var total = files.sumOf { it.length() }
      if (total <= MAX_DISK_BYTES) return
      val target = (MAX_DISK_BYTES * 3) / 4
      for (file in files.sortedBy { it.lastModified() }) {
        if (total <= target) break
        val size = file.length()
        if (file.delete()) {
          total -= size
        }
      }
    }

    private fun Char.isHexDigit(): Boolean =
      (this in '0'..'9') || (this in 'a'..'f') || (this in 'A'..'F')
  }
}

/**
 * Tees a cache-miss immutable asset HTTP response as chunks stream to the WebView, validates
 * SHA-256 digests on derived Bottega bundles, strips non-allowlisted headers, and persists only
 * safe headers + body bytes once `Content-Length` bytes arrive.
 */
internal class BottegaAssetResponseTee(
  private val cache: BottegaTunnelAssetCache,
  private val environmentId: String,
  private val path: String
) {
  private data class ParsedHeaders(
    val bodyOffset: Int,
    val contentLength: Int,
    val safeHeaders: List<String>
  )

  private var buffer: ByteArrayOutputStream? = ByteArrayOutputStream()
  private var parsed: ParsedHeaders? = null
  private var finished = false

  fun append(chunk: ByteArray) {
    if (finished || chunk.isEmpty()) return
    val out = buffer ?: return
    out.write(chunk)

    if (parsed == null) {
      val bytes = out.toByteArray()
      val sep = BottegaTunnelAssetCache.indexOfHeaderEnd(bytes, bytes.size)
      if (sep >= 0) {
        val expectedDigest = BottegaTunnelAssetCache.contentHashedBottegaDigest(path)
        val headers = validateAndExtractSafeHeaders(
          headerBytes = bytes,
          headerLength = sep,
          bodyOffset = sep + 4,
          allowWithoutImmutableHeader = expectedDigest != null
        )
        if (
          headers == null ||
          headers.bodyOffset > BottegaTunnelAssetCache.MAX_ENTRY_BYTES ||
          headers.contentLength > BottegaTunnelAssetCache.MAX_ENTRY_BYTES - headers.bodyOffset
        ) {
          abort()
          return
        }
        parsed = headers
      } else if (out.size() > 16 * 1024) {
        abort()
        return
      }
    }

    val headers = parsed
    if (headers != null) {
      val expectedTotal = headers.bodyOffset + headers.contentLength
      if (out.size() >= expectedTotal) {
        val allBytes = out.toByteArray()
        val expectedDigest = BottegaTunnelAssetCache.contentHashedBottegaDigest(path)
        if (
          expectedDigest != null &&
          BottegaTunnelAssetCache.sha256Hex(allBytes, headers.bodyOffset, headers.contentLength) != expectedDigest
        ) {
          abort()
          return
        }
        val lines = mutableListOf("HTTP/1.1 200 OK")
        lines.addAll(headers.safeHeaders)
        lines.add("Cache-Control: public, max-age=31536000, immutable")
        lines.add("Content-Length: ${headers.contentLength}")
        val headBytes = (lines.joinToString("\r\n") + "\r\n\r\n").toByteArray(Charsets.UTF_8)
        val sanitized = ByteArray(headBytes.size + headers.contentLength).also { dst ->
          System.arraycopy(headBytes, 0, dst, 0, headBytes.size)
          System.arraycopy(allBytes, headers.bodyOffset, dst, headBytes.size, headers.contentLength)
        }
        cache.store(environmentId, path, sanitized)
        abort()
      }
    }
  }

  private fun abort() {
    finished = true
    buffer = null
  }

  private fun validateAndExtractSafeHeaders(
    headerBytes: ByteArray,
    headerLength: Int,
    bodyOffset: Int,
    allowWithoutImmutableHeader: Boolean
  ): ParsedHeaders? {
    val text = String(headerBytes, 0, headerLength, Charsets.UTF_8)
    val lines = text.split("\r\n")
    val statusLine = lines.firstOrNull() ?: return null
    if (!statusLine.startsWith("HTTP/1.1 200") && !statusLine.startsWith("HTTP/1.0 200")) {
      return null
    }
    var immutable = allowWithoutImmutableHeader
    var contentLength: Int? = null
    val safeHeaders = mutableListOf<String>()
    for (i in 1 until lines.size) {
      val line = lines[i]
      val colon = line.indexOf(':')
      if (colon <= 0) continue
      val rawName = line.substring(0, colon)
      val name = rawName.trim().lowercase()
      val value = line.substring(colon + 1).trim()
      if (name == "cache-control" && value.lowercase().contains("immutable")) {
        immutable = true
      } else if (name == "content-length") {
        contentLength = value.toIntOrNull()
      } else if (name == "transfer-encoding" || name == "content-encoding") {
        return null
      } else if (name in ALLOWED_HEADER_NAMES) {
        safeHeaders.add("$rawName: $value")
      }
    }
    if (!immutable || contentLength == null || contentLength <= 0) return null
    return ParsedHeaders(bodyOffset, contentLength, safeHeaders)
  }

  companion object {
    private val ALLOWED_HEADER_NAMES = setOf(
      "content-type",
      "x-content-type-options",
      "referrer-policy",
      "etag"
    )
  }
}
