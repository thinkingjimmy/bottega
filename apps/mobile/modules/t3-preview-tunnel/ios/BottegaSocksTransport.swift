// [INPUT]: Accepted local SOCKS5 connections after CONNECT, environment context, mux client, and persistent asset cache.
// [OUTPUT]: Multiplexed + compressed tunnel transport with per-connection live-verified Open Artifact disk caching, native ticket caching, and transparent legacy fallback.
// [POS]: Bottega stream handler invoked by T3SocksConnection on iOS so inherited T3SocksListener stays minimal.
// [PROTOCOL]: Update this header when making changes.

import Foundation
import Network

private let bottegaSocksReplySucceeded: UInt8 = 0
private let bottegaSocksReplyFailure: UInt8 = 1

private func bottegaSocksReply(_ code: UInt8) -> Data {
  Data([5, code, 0, 1, 0, 0, 0, 0, 0, 0])
}

/// Handles a single SOCKS5 CONNECT session after handshake using native ticket caching,
/// multiplexed `/api/preview/tunnel/mux` transport (with legacy fallback), and persistent disk
/// caching strictly after live per-connection `OPEN_OK` Open Artifact service verification.
final class BottegaSocksStream {
  private let connection: NWConnection
  private let queue: DispatchQueue
  private let environmentId: String
  private let port: UInt16
  private let muxClient: BottegaTunnelMuxClient?
  private let assetCache: BottegaTunnelAssetCache?
  private let requestAccess: T3SocksListener.AccessRequest
  private let onOutcome: (T3TunnelFailure?) -> Void
  private let onClose: () -> Void

  private var toServer = T3HostSwap(from: T3Loopback.standInHost, to: "localhost")
  private var toPage = T3HostSwap(from: "localhost", to: T3Loopback.standInHost)
  private var pendingBytes: Data
  private var socksReplied = false
  private var retriedAccess = false
  private var closed = false
  private var muxHandle: BottegaMuxStreamHandle?
  private var legacyTunnel: URLSessionWebSocketTask?
  private var assetTee: BottegaAssetResponseTee?

  init(
    connection: NWConnection,
    queue: DispatchQueue,
    environmentId: String,
    port: UInt16,
    earlyBytes: [UInt8],
    muxClient: BottegaTunnelMuxClient?,
    assetCache: BottegaTunnelAssetCache?,
    requestAccess: @escaping T3SocksListener.AccessRequest,
    onOutcome: @escaping (T3TunnelFailure?) -> Void,
    onClose: @escaping () -> Void
  ) {
    self.connection = connection
    self.queue = queue
    self.environmentId = environmentId
    self.port = port
    self.pendingBytes = Data(earlyBytes)
    self.muxClient = muxClient
    self.assetCache = assetCache
    self.requestAccess = requestAccess
    self.onOutcome = onOutcome
    self.onClose = onClose
  }

  func start() {
    // Always verify live upstream service identity before any cache read, cache write, or rewrite.
    resolveAndOpenUpstream(forceRefresh: false)
  }

  func close() {
    guard !closed else { return }
    closed = true
    muxHandle?.close()
    muxHandle = nil
    if let legacyTunnel {
      BottegaTunnelWebSocketSession.shared.close(legacyTunnel)
      self.legacyTunnel = nil
    }
    assetTee = nil
    onClose()
  }

  private func finish(_ data: Data?) {
    guard !closed else { return }
    connection.send(
      content: data,
      contentContext: .finalMessage,
      isComplete: true,
      completion: .contentProcessed { [weak self] _ in
        self?.queue.async { self?.close() }
      }
    )
  }

  private func failConnect() {
    if socksReplied {
      close()
    } else {
      finish(bottegaSocksReply(bottegaSocksReplyFailure))
    }
  }

  private func makeAssetTee(cache: BottegaTunnelAssetCache, path: String) -> BottegaAssetResponseTee {
    BottegaAssetResponseTee(
      cache: cache,
      environmentId: environmentId,
      path: path,
      transformBodyForStorage: { [weak self] rawBody in
        guard let self else { return rawBody }
        return self.toPage.isEnabled ? self.toPage.apply(rawBody) : rawBody
      }
    )
  }

  // MARK: - Live-verified Open Artifact HTTP cache inspection (only after OPEN_OK flag 0x01)

  private func readMoreForVerifiedArtifact(_ handle: BottegaMuxStreamHandle) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) {
      [weak self] data, _, isComplete, error in
      guard let self, !closed else { return }
      if let data, !data.isEmpty {
        pendingBytes.append(data)
      }
      if error != nil {
        if pendingBytes.isEmpty {
          close()
        } else {
          forwardBufferedToMux(handle, bytes: pendingBytes, clientEof: true)
        }
        return
      }
      processVerifiedArtifactBuffer(handle, eof: isComplete)
    }
  }

  private func processVerifiedArtifactBuffer(_ handle: BottegaMuxStreamHandle, eof: Bool) {
    guard !closed else { return }
    if pendingBytes.isEmpty {
      if eof {
        handle.sendEof()
      } else {
        readMoreForVerifiedArtifact(handle)
      }
      return
    }

    // Only plain HTTP `GET ` requests can hit or populate the immutable asset cache.
    if pendingBytes[pendingBytes.startIndex] != 0x47 {
      forwardBufferedToMux(handle, bytes: pendingBytes, clientEof: eof)
      return
    }
    if pendingBytes.count >= 4 {
      let idx = pendingBytes.startIndex
      if pendingBytes[idx] != 0x47 || pendingBytes[idx + 1] != 0x45
        || pendingBytes[idx + 2] != 0x54 || pendingBytes[idx + 3] != 0x20
      {
        forwardBufferedToMux(handle, bytes: pendingBytes, clientEof: eof)
        return
      }
    }

    guard let head = BottegaTunnelAssetCache.parseRequestHead(pendingBytes) else {
      if eof || pendingBytes.count > 16 * 1024 {
        forwardBufferedToMux(handle, bytes: pendingBytes, clientEof: eof)
      } else {
        readMoreForVerifiedArtifact(handle)
      }
      return
    }

    if let assetCache,
      head.method == "GET",
      !head.hasRangeOrUpgrade,
      BottegaTunnelAssetCache.isCacheableAssetPath(head.path)
    {
      if let cached = assetCache.lookup(environmentId: environmentId, path: head.path) {
        // Close after serving from disk so each subsequent request re-verifies upstream liveness.
        let reply = BottegaTunnelAssetCache.responseForClient(cached, closeAfter: true)
        pendingBytes = Data()
        muxHandle = nil
        handle.close()
        finish(reply)
        return
      }

      assetTee = makeAssetTee(cache: assetCache, path: head.path)
      let outgoing =
        pendingBytes.count == head.headerEnd
        ? BottegaTunnelAssetCache.withConnectionClose(pendingBytes, headerEnd: head.headerEnd)
        : pendingBytes
      forwardBufferedToMux(handle, bytes: outgoing, clientEof: eof)
      return
    }

    let outgoing =
      head.method == "GET" && !head.hasRangeOrUpgrade
      && BottegaTunnelAssetCache.isArtifactHtmlEntryPath(head.path)
      && pendingBytes.count == head.headerEnd
      ? BottegaTunnelAssetCache.withConnectionClose(pendingBytes, headerEnd: head.headerEnd)
      : pendingBytes
    forwardBufferedToMux(handle, bytes: outgoing, clientEof: eof)
  }

  private func forwardBufferedToMux(
    _ handle: BottegaMuxStreamHandle,
    bytes: Data,
    clientEof: Bool
  ) {
    pendingBytes = Data()
    let outgoing = swapToServer(bytes)
    handle.send(outgoing) { [weak self] error in
      self?.queue.async {
        guard let self, !self.closed else { return }
        if error != nil {
          self.close()
        } else if clientEof {
          handle.sendEof()
        } else {
          self.pumpClientToMux(handle)
        }
      }
    }
  }

  // MARK: - Access resolution and upstream dialing

  private func resolveAndOpenUpstream(forceRefresh: Bool) {
    guard !closed else { return }
    if !forceRefresh, !environmentId.isEmpty,
      let cached = BottegaTunnelAccessCache.shared.validEntry(for: environmentId)
    {
      T3TunnelDiagnostics.shared.note { $0.granted += 1 }
      openUpstream(baseUrl: cached.url, muxSupported: cached.muxSupported, fromCache: true)
      return
    }
    T3TunnelDiagnostics.shared.note { $0.asked += 1 }
    requestAccess { [weak self] url in
      T3TunnelDiagnostics.shared.note { url == nil ? ($0.denied += 1) : ($0.granted += 1) }
      self?.queue.async {
        guard let self, !self.closed else { return }
        guard let url else {
          self.onOutcome(.environment)
          self.failConnect()
          return
        }
        let capability = !self.environmentId.isEmpty
          ? BottegaTunnelAccessCache.shared.muxSupported(for: self.environmentId)
          : nil
        let useMux = capability ?? (self.muxClient != nil)
        self.openUpstream(baseUrl: url, muxSupported: useMux, fromCache: false)
      }
    }
  }

  private func openUpstream(baseUrl: String, muxSupported: Bool, fromCache: Bool) {
    guard !closed else { return }
    if let muxClient, muxSupported {
      openMux(muxClient: muxClient, baseUrl: baseUrl, fromCache: fromCache)
    } else {
      openLegacy(baseUrl: baseUrl, fromCache: fromCache)
    }
  }

  private func openMux(muxClient: BottegaTunnelMuxClient, baseUrl: String, fromCache: Bool) {
    let callbacks = BottegaTunnelMuxClient.StreamCallbacks(
      onOpen: { [weak self] handle, isArtifactService in
        self?.queue.async {
          guard let self, !self.closed else {
            handle.close()
            return
          }
          self.muxHandle = handle
          self.onOutcome(nil)
          self.socksReplied = true
          self.connection.send(
            content: bottegaSocksReply(bottegaSocksReplySucceeded),
            completion: .idempotent
          )
          if isArtifactService && self.assetCache != nil {
            self.processVerifiedArtifactBuffer(handle, eof: false)
          } else if !self.pendingBytes.isEmpty {
            self.forwardBufferedToMux(handle, bytes: self.pendingBytes, clientEof: false)
          } else {
            self.pumpClientToMux(handle)
          }
        }
      },
      onData: { [weak self] chunk in
        self?.queue.async {
          guard let self, !self.closed, let handle = self.muxHandle else { return }
          // Verify SHA-256 and extract safe headers on raw pre-host-swap bytes before rewriting.
          self.assetTee?.appendRaw(chunk)
          let out = self.toPage.isEnabled ? self.toPage.apply(chunk) : chunk
          self.connection.send(
            content: out,
            completion: .contentProcessed { [weak self] error in
              self?.queue.async {
                guard let self, !self.closed else { return }
                if error != nil {
                  self.close()
                } else {
                  handle.acknowledgeDelivered(chunk.count)
                }
              }
            }
          )
        }
      },
      onEof: { [weak self] in
        self?.queue.async {
          guard let self, !self.closed else { return }
          self.finish(nil)
        }
      },
      onReset: { [weak self] in
        self?.queue.async {
          self?.close()
        }
      },
      onOpenError: { [weak self] failure in
        self?.queue.async {
          guard let self, !self.closed else { return }
          switch failure {
          case .unsupported:
            self.openLegacy(baseUrl: baseUrl, fromCache: fromCache)
          case .portRefused:
            self.onOutcome(.port)
            self.failConnect()
          case .outdated:
            self.onOutcome(.outdated)
            self.failConnect()
          case .staleConnection:
            if !self.retriedAccess {
              self.retriedAccess = true
              if fromCache && !self.environmentId.isEmpty {
                BottegaTunnelAccessCache.shared.invalidate(environmentId: self.environmentId)
                self.resolveAndOpenUpstream(forceRefresh: true)
              } else {
                self.openMux(muxClient: muxClient, baseUrl: baseUrl, fromCache: false)
              }
            } else {
              self.onOutcome(.environment)
              self.failConnect()
            }
          case .environment:
            if fromCache && !self.retriedAccess && !self.environmentId.isEmpty {
              self.retriedAccess = true
              BottegaTunnelAccessCache.shared.invalidate(environmentId: self.environmentId)
              self.resolveAndOpenUpstream(forceRefresh: true)
            } else {
              self.onOutcome(.environment)
              self.failConnect()
            }
          }
        }
      }
    )
    muxClient.openStream(port: port, baseUrl: baseUrl, callbacks: callbacks)
  }

  private func openLegacy(baseUrl: String, fromCache: Bool) {
    guard !closed else { return }
    assetTee = nil
    guard var components = URLComponents(string: baseUrl) else {
      onOutcome(.environment)
      return failConnect()
    }
    components.queryItems = (components.queryItems ?? []) + [
      URLQueryItem(name: "port", value: String(port))
    ]
    guard let url = components.url else { return failConnect() }
    let tunnel = BottegaTunnelWebSocketSession.shared.open(url: url, timeoutInterval: 15) {
      [weak self] error in
      if let error { T3TunnelDiagnostics.shared.note { $0.tunnelError = error.localizedDescription } }
      self?.queue.async {
        guard let self, !self.closed, let tunnel = self.legacyTunnel else { return }
        if error != nil {
          let response = tunnel.response as? HTTPURLResponse
          let portRefused = response?.value(forHTTPHeaderField: "x-t3-tunnel-port-refused") != nil
          let failure = T3TunnelFailure.classify(
            status: response?.statusCode,
            portRefused: portRefused
          )
          self.legacyTunnel = nil
          if failure == .environment && fromCache && !self.retriedAccess && !self.environmentId.isEmpty {
            self.retriedAccess = true
            BottegaTunnelAccessCache.shared.invalidate(environmentId: self.environmentId)
            self.resolveAndOpenUpstream(forceRefresh: true)
            return
          }
          self.onOutcome(failure)
          self.failConnect()
          return
        }
        self.onOutcome(nil)
        self.socksReplied = true
        self.connection.send(
          content: bottegaSocksReply(bottegaSocksReplySucceeded),
          completion: .idempotent
        )
        if !self.pendingBytes.isEmpty {
          let early = self.swapToServer(self.pendingBytes)
          self.pendingBytes = Data()
          tunnel.send(.data(early)) { [weak self] sendError in
            self?.queue.async {
              guard let self, !self.closed else { return }
              if sendError != nil {
                self.close()
              } else {
                self.pumpClientToLegacy(tunnel)
              }
            }
          }
        } else {
          self.pumpClientToLegacy(tunnel)
        }
        self.pumpLegacyToClient(tunnel)
      }
    }
    self.legacyTunnel = tunnel
  }

  // MARK: - Byte pumping & host rewriting

  private func swapToServer(_ data: Data) -> Data {
    if !toServer.isDecided {
      let plain = data.first != 0x16
      toServer.decide(plain)
      toPage.decide(plain)
    }
    return toServer.isEnabled ? toServer.apply(data) : data
  }

  private func pumpClientToMux(_ handle: BottegaMuxStreamHandle) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
      [weak self] data, _, isComplete, error in
      guard let self, !closed else { return }
      if let data, !data.isEmpty {
        let outgoing = swapToServer(data)
        handle.send(outgoing) { [weak self] sendError in
          self?.queue.async {
            guard let self, !self.closed else { return }
            if sendError != nil {
              self.close()
            } else if isComplete {
              handle.sendEof()
            } else {
              self.pumpClientToMux(handle)
            }
          }
        }
      } else if isComplete {
        handle.sendEof()
      } else if error != nil {
        close()
      } else {
        pumpClientToMux(handle)
      }
    }
  }

  private func pumpClientToLegacy(_ tunnel: URLSessionWebSocketTask) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
      [weak self] data, _, isComplete, error in
      guard let self, !closed else { return }
      if let data, !data.isEmpty {
        let outgoing = swapToServer(data)
        tunnel.send(.data(outgoing)) { [weak self] sendError in
          self?.queue.async {
            guard let self, !self.closed else { return }
            if sendError != nil || isComplete {
              self.close()
            } else {
              self.pumpClientToLegacy(tunnel)
            }
          }
        }
      } else if isComplete || error != nil {
        close()
      } else {
        pumpClientToLegacy(tunnel)
      }
    }
  }

  private func pumpLegacyToClient(_ tunnel: URLSessionWebSocketTask) {
    tunnel.receive { [weak self] result in
      self?.queue.async {
        guard let self, !self.closed else { return }
        switch result {
        case .failure:
          self.finish(nil)
        case .success(let message):
          let data: Data
          switch message {
          case .data(let bytes): data = bytes
          case .string(let text): data = Data(text.utf8)
          @unknown default: data = Data()
          }
          let out = self.toPage.isEnabled ? self.toPage.apply(data) : data
          self.connection.send(
            content: out,
            completion: .contentProcessed { [weak self] error in
              self?.queue.async {
                guard let self, !self.closed else { return }
                if error != nil {
                  self.close()
                } else {
                  self.pumpLegacyToClient(tunnel)
                }
              }
            }
          )
        }
      }
    }
  }
}
