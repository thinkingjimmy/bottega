// [INPUT]: Ticketed preview tunnel URLs and local SOCKS loopback streams per environment on Android.
// [OUTPUT]: Single persistent multiplexed WebSocket client (`/api/preview/tunnel/mux`) with raw-deflate decompression, bidirectional per-stream flow control, verified Open Artifact service flags, keepalive liveness probes, bounded connect/open timeouts, stale-connection classification, and legacy fallback detection.
// [POS]: Eliminates per-TCP-connection TLS+WebSocket handshakes on Android preview tunnels.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.Inflater
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

private const val MUX_FRAME_OPEN: Byte = 0x01
private const val MUX_FRAME_OPEN_OK: Byte = 0x02
private const val MUX_FRAME_OPEN_ERR: Byte = 0x03
private const val MUX_FRAME_DATA: Byte = 0x04
private const val MUX_FRAME_EOF: Byte = 0x05
private const val MUX_FRAME_RESET: Byte = 0x06
private const val MUX_FRAME_WINDOW: Byte = 0x07
private const val MUX_FRAME_PING: Byte = 0x08
private const val MUX_FRAME_PONG: Byte = 0x09
private const val MUX_FRAME_DATA_DEFLATED: Byte = 0x0a

private const val MUX_OPEN_FLAG_ARTIFACT_SERVICE = 0x01

private const val MUX_ERR_PORT_REFUSED = 1
private const val MUX_INITIAL_WINDOW_BYTES = 512 * 1024
private const val MUX_MAX_WINDOW_BYTES = 16 * 1024 * 1024
private const val MUX_MAX_SEND_CHUNK_BYTES = 32 * 1024
private const val MUX_MAX_DEFLATE_RAW_BYTES = 128 * 1024
private const val MUX_WINDOW_REFILL_THRESHOLD = 128 * 1024
private const val MUX_SEND_HIGH_WATER_BYTES = 2L * 1024 * 1024
private const val MUX_DEFAULT_CONNECT_TIMEOUT_MS = 15_000L
private const val MUX_DEFAULT_OPEN_TIMEOUT_MS = 10_000L
private const val MUX_DEFAULT_PING_INTERVAL_MS = 30_000L
private const val MUX_DEFAULT_PING_TIMEOUT_MS = 4_000L

internal enum class BottegaMuxOpenFailure {
  UNSUPPORTED,
  PORT_REFUSED,
  ENVIRONMENT,
  STALE_CONNECTION,
  OUTDATED
}

internal sealed interface BottegaMuxOpenResult {
  data class Opened(
    val stream: BottegaMuxStream,
    val isArtifactService: Boolean
  ) : BottegaMuxOpenResult

  data class Failed(val failure: BottegaMuxOpenFailure) : BottegaMuxOpenResult
}

internal sealed interface BottegaMuxEvent {
  data class Data(val bytes: ByteArray) : BottegaMuxEvent
  data object Eof : BottegaMuxEvent
  data object Reset : BottegaMuxEvent
}

internal class BottegaMuxStream(
  internal val streamId: Int,
  private val client: BottegaTunnelMuxClient
) {
  private val events = LinkedBlockingQueue<BottegaMuxEvent>()
  private val deliveredSinceRefill = AtomicInteger(0)
  private val closed = AtomicBoolean(false)
  private val sendLock = Object()
  private var sendWindow = MUX_INITIAL_WINDOW_BYTES

  internal fun enqueue(event: BottegaMuxEvent) {
    events.offer(event)
  }

  internal fun addSendCredit(delta: Int) {
    if (delta <= 0) return
    synchronized(sendLock) {
      if (closed.get()) return
      sendWindow = (sendWindow + delta).coerceAtMost(MUX_MAX_WINDOW_BYTES)
      sendLock.notifyAll()
    }
  }

  internal fun markClosedFromRemote() {
    closed.set(true)
    synchronized(sendLock) { sendLock.notifyAll() }
  }

  fun takeEvent(): BottegaMuxEvent = events.take()

  fun sendData(bytes: ByteArray, length: Int): Boolean {
    if (closed.get() || length <= 0) return false
    var offset = 0
    while (offset < length) {
      val allowed: Int = synchronized(sendLock) {
        while (!closed.get() && sendWindow <= 0) {
          try {
            sendLock.wait()
          } catch (_: InterruptedException) {
            return false
          }
        }
        if (closed.get()) return false
        val slice = minOf(length - offset, sendWindow, MUX_MAX_SEND_CHUNK_BYTES)
        sendWindow -= slice
        slice
      }
      if (!client.sendDataSlice(streamId, bytes, offset, allowed)) return false
      offset += allowed
    }
    return true
  }

  fun sendEof() {
    if (closed.get()) return
    client.sendControl(MUX_FRAME_EOF, streamId)
  }

  fun acknowledgeDelivered(byteCount: Int) {
    if (closed.get() || byteCount <= 0) return
    val accumulated = deliveredSinceRefill.addAndGet(byteCount)
    if (accumulated >= MUX_WINDOW_REFILL_THRESHOLD) {
      val delta = deliveredSinceRefill.getAndSet(0)
      if (delta > 0) {
        client.sendWindow(streamId, delta)
      }
    }
  }

  fun close(sendReset: Boolean = true) {
    if (!closed.compareAndSet(false, true)) return
    synchronized(sendLock) { sendLock.notifyAll() }
    client.closeStream(streamId, sendReset)
    events.offer(BottegaMuxEvent.Reset)
  }
}

/** Manages one persistent `/api/preview/tunnel/mux` WebSocket for an environment. */
internal class BottegaTunnelMuxClient(
  private val connectTimeoutMs: Long = MUX_DEFAULT_CONNECT_TIMEOUT_MS,
  private val openTimeoutMs: Long = MUX_DEFAULT_OPEN_TIMEOUT_MS,
  private val pingIntervalMs: Long = MUX_DEFAULT_PING_INTERVAL_MS,
  private val pingTimeoutMs: Long = MUX_DEFAULT_PING_TIMEOUT_MS
) {
  private data class PendingOpen(
    val port: Int,
    val future: CompletableFuture<BottegaMuxOpenResult>
  )

  private class ActiveStream(
    val onReusedConnection: Boolean,
    val stream: BottegaMuxStream,
    val openFuture: CompletableFuture<BottegaMuxOpenResult>
  ) {
    @Volatile var opened = false
    var openTimeoutFuture: ScheduledFuture<*>? = null

    fun cancelOpenTimeout() {
      openTimeoutFuture?.cancel(false)
      openTimeoutFuture = null
    }
  }

  private val lock = Any()
  private var webSocket: WebSocket? = null
  private var connectionGeneration = 0L
  private var connecting = false
  private var connected = false
  private var activeBaseKey: String? = null
  private var unsupportedBaseKey: String? = null
  private var lastReceivedAtMs = 0L
  private var connectTimeoutFuture: ScheduledFuture<*>? = null
  private var pingFuture: ScheduledFuture<*>? = null
  private var pingTimeoutFuture: ScheduledFuture<*>? = null
  private var pendingReconnectBaseUrl: String? = null
  private var pendingReconnectBaseKey: String? = null
  private var nextStreamId = 1
  private val pendingOpens = mutableListOf<PendingOpen>()
  private val streams = mutableMapOf<Int, ActiveStream>()

  fun prewarm(baseUrl: String) {
    synchronized(lock) {
      val key = baseOriginKey(baseUrl)
      if (unsupportedBaseKey == key) return
      if (connected && activeBaseKey == key) {
        if (pingIntervalMs > 0L && nowMs() - lastReceivedAtMs >= pingIntervalMs) {
          sendLivenessPingLocked(connectionGeneration, baseUrl, key)
        }
        return
      }
      if (connecting && activeBaseKey == key) return
      if (activeBaseKey != null && activeBaseKey != key) {
        teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = false)
      }
      connectMuxLocked(baseUrl, key)
    }
  }

  fun openStream(port: Int, baseUrl: String): CompletableFuture<BottegaMuxOpenResult> {
    val future = CompletableFuture<BottegaMuxOpenResult>()
    synchronized(lock) {
      val key = baseOriginKey(baseUrl)
      if (unsupportedBaseKey == key) {
        future.complete(BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.UNSUPPORTED))
        return future
      }
      if (activeBaseKey != null && activeBaseKey != key) {
        teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = false)
      }
      if (connected && webSocket != null) {
        sendOpenLocked(port, future, onReusedConnection = true)
        return future
      }
      pendingOpens.add(PendingOpen(port, future))
      if (!connecting) {
        connectMuxLocked(baseUrl, key)
      }
    }
    return future
  }

  fun stop() {
    synchronized(lock) {
      teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = false)
    }
  }

  internal fun sendDataSlice(streamId: Int, bytes: ByteArray, offset: Int, length: Int): Boolean {
    val ws = synchronized(lock) {
      if (!connected || !streams.containsKey(streamId)) return false
      webSocket
    } ?: return false
    val frame = encodeFrame(MUX_FRAME_DATA, streamId, bytes, offset, length)
    val sent = ws.send(frame)
    while (ws.queueSize() > MUX_SEND_HIGH_WATER_BYTES && synchronized(lock) { webSocket === ws && connected }) {
      runCatching { Thread.sleep(5) }
    }
    return sent
  }

  internal fun sendControl(type: Byte, streamId: Int, payload: ByteArray = EMPTY_BYTES) {
    val ws = synchronized(lock) {
      if (!connected) return
      webSocket
    } ?: return
    ws.send(encodeFrame(type, streamId, payload, 0, payload.size))
  }

  internal fun sendWindow(streamId: Int, delta: Int) {
    val payload = byteArrayOf(
      ((delta ushr 24) and 0xff).toByte(),
      ((delta ushr 16) and 0xff).toByte(),
      ((delta ushr 8) and 0xff).toByte(),
      (delta and 0xff).toByte()
    )
    sendControl(MUX_FRAME_WINDOW, streamId, payload)
  }

  internal fun closeStream(streamId: Int, sendReset: Boolean) {
    val ws = synchronized(lock) {
      val removed = streams.remove(streamId) ?: return
      removed.cancelOpenTimeout()
      removed.openFuture.complete(BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.ENVIRONMENT))
      if (sendReset && connected) webSocket else null
    }
    ws?.send(encodeFrame(MUX_FRAME_RESET, streamId, EMPTY_BYTES, 0, 0))
  }

  private fun connectMuxLocked(baseUrl: String, baseKey: String) {
    val muxUrl = muxEndpointUrl(baseUrl)
    if (muxUrl == null) {
      failPendingLocked(BottegaMuxOpenFailure.UNSUPPORTED)
      return
    }
    connectTimeoutFuture?.cancel(false)
    connectTimeoutFuture = null
    webSocket?.cancel()
    webSocket = null
    connectionGeneration += 1L
    val generation = connectionGeneration
    connecting = true
    connected = false
    activeBaseKey = baseKey

    if (connectTimeoutMs > 0L) {
      connectTimeoutFuture = scheduler.schedule(
        {
          synchronized(lock) {
            if (connectionGeneration != generation || !connecting) return@synchronized
            teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = false)
          }
        },
        connectTimeoutMs,
        TimeUnit.MILLISECONDS
      )
    }

    webSocket = BottegaTunnelHttpClient.shared.newWebSocket(
      Request.Builder().url(muxUrl).build(),
      object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          synchronized(lock) {
            if (connectionGeneration != generation || this@BottegaTunnelMuxClient.webSocket !== webSocket) {
              webSocket.cancel()
              return
            }
            connectTimeoutFuture?.cancel(false)
            connectTimeoutFuture = null
            connecting = false
            connected = true
            lastReceivedAtMs = nowMs()
            scheduleKeepaliveLocked(generation, pingIntervalMs)
            val queued = pendingOpens.toList()
            pendingOpens.clear()
            for (item in queued) {
              if (item.future.isCancelled) continue
              sendOpenLocked(item.port, item.future, onReusedConnection = false)
            }
          }
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
          handleIncomingFrame(generation, bytes.toByteArray())
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
          handleIncomingFrame(generation, text.toByteArray(Charsets.UTF_8))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          webSocket.close(1000, null)
          synchronized(lock) {
            if (connectionGeneration != generation || this@BottegaTunnelMuxClient.webSocket !== webSocket) {
              return
            }
            teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = connected)
          }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          synchronized(lock) {
            if (connectionGeneration != generation || this@BottegaTunnelMuxClient.webSocket !== webSocket) {
              return
            }
            val wasConnected = connected
            val status = response?.code
            val isDisabled = response?.header("x-t3-tunnel-disabled") != null
            val failure = if (!isDisabled && status != null && (status in 200..299 || status == 404)) {
              unsupportedBaseKey = baseKey
              BottegaMuxOpenFailure.UNSUPPORTED
            } else {
              BottegaMuxOpenFailure.ENVIRONMENT
            }
            teardownLocked(failure, allowProactiveReconnect = wasConnected)
          }
        }
      }
    )
  }

  private fun scheduleKeepaliveLocked(generation: Long, delayMs: Long) {
    pingFuture?.cancel(false)
    pingFuture = null
    if (pingIntervalMs <= 0L) return
    pingFuture = scheduler.schedule(
      {
        synchronized(lock) {
          if (connectionGeneration != generation || !connected) return@synchronized
          val elapsedMs = nowMs() - lastReceivedAtMs
          if (elapsedMs + 50L >= pingIntervalMs) {
            sendLivenessPingLocked(generation, null, null)
            scheduleKeepaliveLocked(generation, pingIntervalMs)
          } else {
            scheduleKeepaliveLocked(generation, (pingIntervalMs - elapsedMs).coerceAtLeast(50L))
          }
        }
      },
      delayMs.coerceAtLeast(50L),
      TimeUnit.MILLISECONDS
    )
  }

  private fun sendLivenessPingLocked(
    generation: Long,
    reconnectBaseUrl: String?,
    reconnectBaseKey: String?
  ) {
    val ws = webSocket
    if (!connected || ws == null || connectionGeneration != generation) return
    if (reconnectBaseUrl != null && reconnectBaseKey != null) {
      pendingReconnectBaseUrl = reconnectBaseUrl
      pendingReconnectBaseKey = reconnectBaseKey
    }
    if (pingTimeoutFuture != null) return
    if (pingTimeoutMs > 0L) {
      pingTimeoutFuture = scheduler.schedule(
        {
          synchronized(lock) {
            if (connectionGeneration != generation || !connected) return@synchronized
            teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = true)
          }
        },
        pingTimeoutMs,
        TimeUnit.MILLISECONDS
      )
    }
    if (!ws.send(encodeFrame(MUX_FRAME_PING, 0, EMPTY_BYTES, 0, 0))) {
      teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = true)
    }
  }

  private fun sendOpenLocked(
    port: Int,
    future: CompletableFuture<BottegaMuxOpenResult>,
    onReusedConnection: Boolean
  ) {
    val ws = webSocket
    if (ws == null) {
      future.complete(BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.ENVIRONMENT))
      return
    }
    val generation = connectionGeneration
    while (nextStreamId == 0 || streams.containsKey(nextStreamId)) {
      nextStreamId = if (nextStreamId == Int.MAX_VALUE) 1 else nextStreamId + 1
    }
    val streamId = nextStreamId
    nextStreamId = if (nextStreamId == Int.MAX_VALUE) 1 else nextStreamId + 1
    val stream = BottegaMuxStream(streamId, this)
    val entry = ActiveStream(onReusedConnection, stream, future)
    if (openTimeoutMs > 0L) {
      entry.openTimeoutFuture = scheduler.schedule(
        {
          synchronized(lock) {
            if (connectionGeneration != generation) return@synchronized
            val current = streams[streamId] ?: return@synchronized
            if (current !== entry || current.opened) return@synchronized
            teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = true)
          }
        },
        openTimeoutMs,
        TimeUnit.MILLISECONDS
      )
    }
    streams[streamId] = entry
    val payload = byteArrayOf(((port ushr 8) and 0xff).toByte(), (port and 0xff).toByte())
    if (!ws.send(encodeFrame(MUX_FRAME_OPEN, streamId, payload, 0, payload.size))) {
      teardownLocked(BottegaMuxOpenFailure.ENVIRONMENT, allowProactiveReconnect = true)
    }
  }

  private fun handleIncomingFrame(generation: Long, frame: ByteArray) {
    if (frame.size < 5) return
    synchronized(lock) {
      if (connectionGeneration != generation) return
      lastReceivedAtMs = nowMs()
      pingTimeoutFuture?.cancel(false)
      pingTimeoutFuture = null
      pendingReconnectBaseUrl = null
      pendingReconnectBaseKey = null
    }
    val type = frame[0]
    val streamId =
      ((frame[1].toInt() and 0xff) shl 24) or
        ((frame[2].toInt() and 0xff) shl 16) or
        ((frame[3].toInt() and 0xff) shl 8) or
        (frame[4].toInt() and 0xff)
    val payloadLen = frame.size - 5

    when (type) {
      MUX_FRAME_OPEN_OK -> {
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          val entry = streams[streamId] ?: return
          if (entry.opened) return
          entry.cancelOpenTimeout()
          entry.opened = true
          entry
        }
        val flags = if (payloadLen > 0) frame[5].toInt() and 0xff else 0
        val isArtifactService = (flags and MUX_OPEN_FLAG_ARTIFACT_SERVICE) != 0
        if (!active.openFuture.complete(BottegaMuxOpenResult.Opened(active.stream, isArtifactService))) {
          active.stream.close(sendReset = true)
        }
      }

      MUX_FRAME_OPEN_ERR -> {
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams.remove(streamId)?.also { it.cancelOpenTimeout() }
        } ?: return
        active.stream.markClosedFromRemote()
        val code = if (payloadLen > 0) frame[5].toInt() and 0xff else 0
        val failure = if (code == MUX_ERR_PORT_REFUSED) {
          BottegaMuxOpenFailure.PORT_REFUSED
        } else {
          BottegaMuxOpenFailure.ENVIRONMENT
        }
        active.openFuture.complete(BottegaMuxOpenResult.Failed(failure))
      }

      MUX_FRAME_DATA -> {
        if (payloadLen <= 0) return
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams[streamId]
        } ?: return
        active.stream.enqueue(BottegaMuxEvent.Data(frame.copyOfRange(5, frame.size)))
      }

      MUX_FRAME_DATA_DEFLATED -> {
        if (payloadLen < 4) return
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams[streamId]
        } ?: return
        val rawLen =
          ((frame[5].toInt() and 0xff) shl 24) or
            ((frame[6].toInt() and 0xff) shl 16) or
            ((frame[7].toInt() and 0xff) shl 8) or
            (frame[8].toInt() and 0xff)
        val inflated = if (rawLen in 1..MUX_MAX_DEFLATE_RAW_BYTES) {
          inflateRaw(frame, 9, frame.size - 9, rawLen)
        } else {
          null
        }
        if (inflated == null) {
          synchronized(lock) { streams.remove(streamId) }
          active.stream.markClosedFromRemote()
          sendControl(MUX_FRAME_RESET, streamId)
          active.stream.enqueue(BottegaMuxEvent.Reset)
          return
        }
        active.stream.enqueue(BottegaMuxEvent.Data(inflated))
      }

      MUX_FRAME_WINDOW -> {
        if (payloadLen < 4) return
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams[streamId]
        } ?: return
        val delta =
          ((frame[5].toInt() and 0xff) shl 24) or
            ((frame[6].toInt() and 0xff) shl 16) or
            ((frame[7].toInt() and 0xff) shl 8) or
            (frame[8].toInt() and 0xff)
        if (delta > 0) {
          active.stream.addSendCredit(delta)
        }
      }

      MUX_FRAME_EOF -> {
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams[streamId]
        } ?: return
        active.stream.enqueue(BottegaMuxEvent.Eof)
      }

      MUX_FRAME_RESET -> {
        val active = synchronized(lock) {
          if (connectionGeneration != generation) return
          streams.remove(streamId)?.also { it.cancelOpenTimeout() }
        } ?: return
        active.stream.markClosedFromRemote()
        if (!active.opened) {
          active.openFuture.complete(BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.ENVIRONMENT))
        }
        active.stream.enqueue(BottegaMuxEvent.Reset)
      }

      MUX_FRAME_PING -> {
        val payload = if (payloadLen > 0) frame.copyOfRange(5, frame.size) else EMPTY_BYTES
        sendControl(MUX_FRAME_PONG, 0, payload)
      }

      MUX_FRAME_PONG -> Unit
    }
  }

  private fun teardownLocked(failure: BottegaMuxOpenFailure, allowProactiveReconnect: Boolean) {
    connectionGeneration += 1L
    connectTimeoutFuture?.cancel(false)
    connectTimeoutFuture = null
    pingFuture?.cancel(false)
    pingFuture = null
    pingTimeoutFuture?.cancel(false)
    pingTimeoutFuture = null
    val reconnectUrl = pendingReconnectBaseUrl
    val reconnectKey = pendingReconnectBaseKey
    pendingReconnectBaseUrl = null
    pendingReconnectBaseKey = null
    webSocket?.cancel()
    webSocket = null
    connecting = false
    connected = false
    activeBaseKey = null
    failPendingLocked(failure)
    val active = streams.values.toList()
    streams.clear()
    var hadUnopenedReusedStream = false
    for (entry in active) {
      entry.cancelOpenTimeout()
      entry.stream.markClosedFromRemote()
      if (entry.opened) {
        entry.stream.enqueue(BottegaMuxEvent.Reset)
      } else if (failure == BottegaMuxOpenFailure.ENVIRONMENT && entry.onReusedConnection) {
        hadUnopenedReusedStream = true
        entry.openFuture.complete(BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.STALE_CONNECTION))
      } else {
        entry.openFuture.complete(BottegaMuxOpenResult.Failed(failure))
      }
    }
    if (
      allowProactiveReconnect &&
      !hadUnopenedReusedStream &&
      failure == BottegaMuxOpenFailure.ENVIRONMENT &&
      !connecting &&
      !connected &&
      pendingOpens.isEmpty() &&
      reconnectUrl != null &&
      reconnectKey != null &&
      unsupportedBaseKey != reconnectKey
    ) {
      connectMuxLocked(reconnectUrl, reconnectKey)
    }
  }

  private fun failPendingLocked(failure: BottegaMuxOpenFailure) {
    val queued = pendingOpens.toList()
    pendingOpens.clear()
    for (item in queued) {
      item.future.complete(BottegaMuxOpenResult.Failed(failure))
    }
  }

  companion object {
    private val EMPTY_BYTES = ByteArray(0)
    private val scheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { runnable ->
      Thread(runnable, "bottega-preview-mux-timer").apply { isDaemon = true }
    }

    private fun nowMs(): Long = System.nanoTime() / 1_000_000L

    internal fun encodeFrame(
      type: Byte,
      streamId: Int,
      payload: ByteArray,
      offset: Int,
      payloadLen: Int
    ): ByteString {
      val out = ByteArray(5 + payloadLen)
      out[0] = type
      out[1] = ((streamId ushr 24) and 0xff).toByte()
      out[2] = ((streamId ushr 16) and 0xff).toByte()
      out[3] = ((streamId ushr 8) and 0xff).toByte()
      out[4] = (streamId and 0xff).toByte()
      if (payloadLen > 0) {
        System.arraycopy(payload, offset, out, 5, payloadLen)
      }
      return out.toByteString(0, out.size)
    }

    internal fun inflateRaw(
      source: ByteArray,
      offset: Int,
      length: Int,
      expectedLength: Int
    ): ByteArray? {
      val inflater = Inflater(true)
      return try {
        inflater.setInput(source, offset, length)
        val dst = ByteArray(expectedLength)
        var total = 0
        while (total < expectedLength && !inflater.finished()) {
          val written = inflater.inflate(dst, total, expectedLength - total)
          if (written == 0) {
            if (inflater.needsInput() || inflater.needsDictionary()) break
          } else {
            total += written
          }
        }
        if (total == expectedLength) dst else null
      } catch (_: Exception) {
        null
      } finally {
        inflater.end()
      }
    }

    private fun muxEndpointUrl(baseUrl: String): okhttp3.HttpUrl? {
      val http = baseUrl.replaceFirst(Regex("^ws"), "http").toHttpUrlOrNull() ?: return null
      val path = http.encodedPath
      return when {
        path.endsWith("/api/preview/tunnel/mux") -> http
        path.endsWith("/api/preview/tunnel") -> http.newBuilder().addPathSegment("mux").build()
        else -> null
      }
    }

    private fun baseOriginKey(baseUrl: String): String {
      val http = baseUrl.replaceFirst(Regex("^ws"), "http").toHttpUrlOrNull() ?: return baseUrl
      return "${http.scheme}://${http.host}:${http.port}${http.encodedPath}"
    }
  }
}
