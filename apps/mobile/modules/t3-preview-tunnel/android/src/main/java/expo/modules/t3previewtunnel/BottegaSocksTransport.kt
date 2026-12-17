// [INPUT]: Accepted Android SOCKS4/SOCKS5 CONNECT sockets, environment context, mux client, and persistent asset cache.
// [OUTPUT]: Multiplexed + compressed tunnel transport with per-connection live-verified Open Artifact disk caching, clean stream-slot release on server-first EOF, native ticket cache, and transparent legacy fallback.
// [POS]: Bottega transport helper invoked by Android SocksListener so inherited SocksListener stays minimal.
// [PROTOCOL]: Update this header when making changes.

package expo.modules.t3previewtunnel

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.OutputStream
import java.net.Socket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

private const val BOTTEGA_SEND_HIGH_WATER_BYTES = 1024L * 1024
private const val MAX_INTERCEPT_HEAD_BYTES = 16 * 1024
private const val CLIENT_EOF_DRAIN_MS = 250L

internal object BottegaSocksTransport {
  fun connect(
    socket: Socket,
    input: DataInputStream,
    output: OutputStream,
    port: Int,
    reply: (Boolean) -> ByteArray,
    environmentId: String,
    muxClient: BottegaTunnelMuxClient?,
    assetCache: BottegaTunnelAssetCache?,
    requestAccess: () -> String?,
    setLastFailure: (TunnelFailure?) -> Unit
  ) {
    // Always verify live upstream service identity before any cache read, cache write, or rewrite.
    var retriedAccess = false
    var retryUrl: String? = null
    while (true) {
      val reuseUrl = retryUrl
      retryUrl = null
      val cached = if (reuseUrl == null && !retriedAccess && environmentId.isNotEmpty()) {
        BottegaTunnelAccessCache.validEntry(environmentId)
      } else {
        null
      }
      val fromCache = cached != null
      val baseUrl = reuseUrl ?: cached?.url ?: requestAccess()
      if (baseUrl == null) {
        setLastFailure(TunnelFailure.ENVIRONMENT)
        runCatching { output.write(reply(false)) }
        return
      }
      val useMux = if (cached != null) {
        cached.muxSupported
      } else {
        val capability = if (environmentId.isNotEmpty()) {
          BottegaTunnelAccessCache.muxSupported(environmentId)
        } else {
          null
        }
        capability ?: (muxClient != null)
      }

      var retryFreshAccess = false
      if (muxClient != null && useMux) {
        val openFuture = muxClient.openStream(port, baseUrl)
        val openResult = runCatching {
          openFuture.get(25, TimeUnit.SECONDS)
        }.getOrElse {
          if (!openFuture.cancel(false) && openFuture.isDone && !openFuture.isCancelled) {
            (openFuture.getNow(null) as? BottegaMuxOpenResult.Opened)?.stream?.close(sendReset = true)
          }
          BottegaMuxOpenResult.Failed(BottegaMuxOpenFailure.ENVIRONMENT)
        }

        when (openResult) {
          is BottegaMuxOpenResult.Opened -> {
            setLastFailure(null)
            if (runCatching { output.write(reply(true)) }.isFailure) {
              openResult.stream.close(sendReset = true)
              return
            }
            socket.soTimeout = 0
            if (openResult.isArtifactService && assetCache != null) {
              handleVerifiedArtifactMuxStream(
                socket = socket,
                input = input,
                output = output,
                stream = openResult.stream,
                environmentId = environmentId,
                assetCache = assetCache
              )
            } else {
              pumpMuxStream(
                socket = socket,
                input = input,
                output = output,
                stream = openResult.stream,
                initialBytes = null,
                initialTee = null
              )
            }
            return
          }

          is BottegaMuxOpenResult.Failed -> {
            when (openResult.failure) {
              BottegaMuxOpenFailure.UNSUPPORTED -> {
                // Fall through immediately to legacy per-socket tunnel below.
              }

              BottegaMuxOpenFailure.PORT_REFUSED -> {
                setLastFailure(TunnelFailure.PORT)
                runCatching { output.write(reply(false)) }
                return
              }

              BottegaMuxOpenFailure.OUTDATED -> {
                setLastFailure(TunnelFailure.OUTDATED)
                runCatching { output.write(reply(false)) }
                return
              }

              BottegaMuxOpenFailure.STALE_CONNECTION -> {
                if (!retriedAccess) {
                  retriedAccess = true
                  if (fromCache && environmentId.isNotEmpty()) {
                    BottegaTunnelAccessCache.invalidate(environmentId)
                  } else {
                    retryUrl = baseUrl
                  }
                  retryFreshAccess = true
                } else {
                  setLastFailure(TunnelFailure.ENVIRONMENT)
                  runCatching { output.write(reply(false)) }
                  return
                }
              }

              BottegaMuxOpenFailure.ENVIRONMENT -> {
                if (fromCache && !retriedAccess && environmentId.isNotEmpty()) {
                  retriedAccess = true
                  BottegaTunnelAccessCache.invalidate(environmentId)
                  retryFreshAccess = true
                } else {
                  setLastFailure(TunnelFailure.ENVIRONMENT)
                  runCatching { output.write(reply(false)) }
                  return
                }
              }
            }
          }
        }
      }

      if (retryFreshAccess) continue

      val legacyOutcome = openAndPumpLegacy(
        socket, input, output, port, baseUrl, reply, setLastFailure
      )
      if (legacyOutcome == TunnelFailure.ENVIRONMENT && fromCache && !retriedAccess && environmentId.isNotEmpty()) {
        retriedAccess = true
        BottegaTunnelAccessCache.invalidate(environmentId)
        continue
      }
      if (legacyOutcome != null) {
        runCatching { output.write(reply(false)) }
      }
      return
    }
  }

  private fun handleVerifiedArtifactMuxStream(
    socket: Socket,
    input: DataInputStream,
    output: OutputStream,
    stream: BottegaMuxStream,
    environmentId: String,
    assetCache: BottegaTunnelAssetCache
  ) {
    val pending = ByteArrayOutputStream()
    val readBuf = ByteArray(8192)

    while (true) {
      val current = pending.toByteArray()
      val length = current.size
      if (length == 0) {
        val count = input.read(readBuf)
        if (count < 0) {
          stream.sendEof()
          stream.close(sendReset = true)
          return
        }
        pending.write(readBuf, 0, count)
        continue
      }

      // Only plain HTTP `GET ` requests are eligible for cache inspection or Connection: close rewrite.
      if (
        current[0] != 'G'.code.toByte() ||
        (length >= 4 && (
          current[0] != 'G'.code.toByte() ||
            current[1] != 'E'.code.toByte() ||
            current[2] != 'T'.code.toByte() ||
            current[3] != ' '.code.toByte()
          ))
      ) {
        pumpMuxStream(socket, input, output, stream, current, null)
        return
      }

      val head = BottegaTunnelAssetCache.parseRequestHead(current, length)
      if (head == null) {
        if (length > MAX_INTERCEPT_HEAD_BYTES) {
          pumpMuxStream(socket, input, output, stream, current, null)
          return
        }
        val count = input.read(readBuf)
        if (count < 0) {
          pumpMuxStream(socket, input, output, stream, current, null)
          return
        }
        pending.write(readBuf, 0, count)
        continue
      }

      if (
        head.method == "GET" &&
        !head.hasRangeOrUpgrade &&
        BottegaTunnelAssetCache.isCacheableAssetPath(head.path)
      ) {
        val cached = assetCache.lookup(environmentId, head.path)
        if (cached != null) {
          // Close after serving from disk so each subsequent request re-verifies upstream liveness.
          val replyBytes = BottegaTunnelAssetCache.responseForClient(
            cached = cached,
            closeAfter = true
          )
          stream.close(sendReset = true)
          output.write(replyBytes)
          output.flush()
          runCatching { socket.shutdownOutput() }
          return
        }

        val outgoing = if (length == head.headerEnd) {
          BottegaTunnelAssetCache.withConnectionClose(current, length, head.headerEnd)
        } else {
          current
        }
        val tee = BottegaAssetResponseTee(assetCache, environmentId, head.path)
        pumpMuxStream(socket, input, output, stream, outgoing, tee)
        return
      }

      val outgoing = if (
        head.method == "GET" &&
        !head.hasRangeOrUpgrade &&
        BottegaTunnelAssetCache.isArtifactHtmlEntryPath(head.path) &&
        length == head.headerEnd
      ) {
        BottegaTunnelAssetCache.withConnectionClose(current, length, head.headerEnd)
      } else {
        current
      }
      pumpMuxStream(socket, input, output, stream, outgoing, null)
      return
    }
  }

  private fun pumpMuxStream(
    socket: Socket,
    input: DataInputStream,
    output: OutputStream,
    stream: BottegaMuxStream,
    initialBytes: ByteArray?,
    initialTee: BottegaAssetResponseTee?
  ) {
    val teeRef = AtomicReference<BottegaAssetResponseTee?>(initialTee)
    val clientSentEof = AtomicBoolean(false)
    val reader = Thread({
      val buffer = ByteArray(64 * 1024)
      try {
        if (initialBytes != null && initialBytes.isNotEmpty()) {
          if (!stream.sendData(initialBytes, initialBytes.size)) return@Thread
        }
        var count = input.read(buffer)
        while (count >= 0) {
          if (!stream.sendData(buffer, count)) return@Thread
          count = input.read(buffer)
        }
        stream.sendEof()
        clientSentEof.set(true)
      } catch (_: Exception) {
        stream.close(sendReset = true)
      }
    }, "bottega-preview-mux-up").apply { isDaemon = true }
    reader.start()

    var cleanEof = false
    try {
      while (true) {
        when (val event = stream.takeEvent()) {
          is BottegaMuxEvent.Data -> {
            output.write(event.bytes)
            teeRef.get()?.append(event.bytes)
            stream.acknowledgeDelivered(event.bytes.size)
          }

          BottegaMuxEvent.Eof -> {
            cleanEof = true
            break
          }

          BottegaMuxEvent.Reset -> break
        }
      }
    } catch (_: Exception) {
      stream.close(sendReset = true)
    } finally {
      if (cleanEof) {
        runCatching {
          output.flush()
          socket.shutdownOutput()
        }
        // Wait briefly for the browser to send its clean FIN; if it hasn't before we abandon the
        // local socket, send RESET so the server releases the mux stream slot immediately.
        runCatching { reader.join(CLIENT_EOF_DRAIN_MS) }
        stream.close(sendReset = !clientSentEof.get())
      } else {
        stream.close(sendReset = true)
        runCatching { socket.close() }
        runCatching { reader.join(CLIENT_EOF_DRAIN_MS) }
      }
    }
  }

  private fun openAndPumpLegacy(
    socket: Socket,
    input: DataInputStream,
    output: OutputStream,
    port: Int,
    baseUrl: String,
    reply: (Boolean) -> ByteArray,
    setLastFailure: (TunnelFailure?) -> Unit
  ): TunnelFailure? {
    val url = baseUrl.replaceFirst(Regex("^ws"), "http").toHttpUrlOrNull()
      ?.newBuilder()?.addQueryParameter("port", port.toString())?.build()
    if (url == null) {
      setLastFailure(TunnelFailure.ENVIRONMENT)
      return TunnelFailure.ENVIRONMENT
    }
    val opened = CompletableFuture<Boolean>()
    var failure = TunnelFailure.ENVIRONMENT
    val replied = CompletableFuture<Unit>()
    val closed = CompletableFuture<Unit>()

    fun writeToPage(ws: WebSocket, bytes: ByteArray) {
      runCatching {
        replied.get()
        output.write(bytes)
      }.onFailure { ws.cancel() }
    }

    val ws = BottegaTunnelHttpClient.shared.newWebSocket(
      Request.Builder().url(url).build(),
      object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          opened.complete(true)
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
          writeToPage(webSocket, bytes.toByteArray())
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
          writeToPage(webSocket, text.toByteArray(Charsets.UTF_8))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          webSocket.close(1000, null)
          closed.complete(Unit)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          if (!opened.isDone) {
            failure = TunnelFailure.classify(
              response?.code,
              response?.header("x-t3-tunnel-port-refused") != null
            )
          }
          opened.complete(false)
          closed.complete(Unit)
        }
      }
    )

    if (!runCatching { opened.get(15, TimeUnit.SECONDS) }.getOrDefault(false)) {
      setLastFailure(failure)
      replied.completeExceptionally(java.io.IOException("tunnel did not open"))
      ws.cancel()
      return failure
    }

    if (runCatching { output.write(reply(true)) }.isFailure) {
      replied.completeExceptionally(java.io.IOException("SOCKS client went away"))
      ws.cancel()
      return null
    }
    setLastFailure(null)
    replied.complete(Unit)
    socket.soTimeout = 0

    val reader = Thread({
      val buffer = ByteArray(64 * 1024)
      try {
        var count = input.read(buffer)
        while (count >= 0) {
          ws.send(buffer.toByteString(0, count))
          while (ws.queueSize() > BOTTEGA_SEND_HIGH_WATER_BYTES && !closed.isDone) Thread.sleep(5)
          count = input.read(buffer)
        }
        ws.close(1000, null)
      } catch (_: Exception) {
        ws.cancel()
      }
    }, "t3-preview-tunnel-up").apply { isDaemon = true }
    reader.start()
    closed.get()
    runCatching {
      output.flush()
      socket.shutdownOutput()
    }
    reader.join(1000)
    return null
  }
}
