/**
 * [INPUT]: iOS Keychain items written by expo-secure-store, ExpoAppDelegateSubscriber lifecycle, and T3ConnectPreconnectCore.
 * [OUTPUT]: Cold-start native Connect WebSocket preconnector (valid DPoP tokens), TLS 1.3 warmer (expired tokens), race-free handoff adapter, and AppDelegate subscriber.
 * [POS]: Runs in didFinishLaunchingWithOptions before Hermes finishes booting and hands live sockets off to T3WebSocketModule.
 * [PROTOCOL]: Update this header when making changes.
 */

import ExpoModulesCore
import Foundation
import Security
import UIKit
import os

struct T3PreconnectedSocketCallbacks: @unchecked Sendable {
  let onOpen: (URLSessionWebSocketTask) -> Void
  let onClose: (URLSessionWebSocketTask.CloseCode, Data?) -> Void
  let onComplete: (Error?) -> Void
}

private enum T3PreconnectAttachOutcome {
  case connecting
  case alreadyOpen
}

/// Holds a pre-connected Connect WebSocket started in AppDelegate before JS finishes booting,
/// providing a race-free handoff into `T3WebSocketModule` with automatic TTL cleanup.
private final class T3PreconnectedWebSocket: @unchecked Sendable {
  let task: URLSessionWebSocketTask
  let startedAt: Date
  private let lock = NSLock()
  private var isOpened = false
  private var isCompleted = false
  private var callbacks: T3PreconnectedSocketCallbacks?
  private var timeoutWorkItem: DispatchWorkItem?

  init(task: URLSessionWebSocketTask, ttl: TimeInterval, onExpire: @escaping () -> Void) {
    self.task = task
    self.startedAt = Date()
    let work = DispatchWorkItem { [weak self] in
      guard let self else { return }
      if self.cancelIfUnclaimed() {
        onExpire()
      }
    }
    self.timeoutWorkItem = work
    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + ttl, execute: work)
  }

  fileprivate func attach(callbacks: T3PreconnectedSocketCallbacks) -> T3PreconnectAttachOutcome? {
    lock.lock()
    defer { lock.unlock() }
    guard self.callbacks == nil, !isCompleted else { return nil }
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    self.callbacks = callbacks
    return isOpened ? .alreadyOpen : .connecting
  }

  @discardableResult
  func cancelIfUnclaimed() -> Bool {
    lock.lock()
    guard callbacks == nil, !isCompleted else {
      lock.unlock()
      return false
    }
    isCompleted = true
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    lock.unlock()
    task.cancel(with: .goingAway, reason: nil)
    return true
  }

  fileprivate func handleOpen() {
    lock.lock()
    if isCompleted {
      lock.unlock()
      return
    }
    isOpened = true
    let activeCallbacks = callbacks
    lock.unlock()
    activeCallbacks?.onOpen(task)
  }

  fileprivate func handleClose(code: URLSessionWebSocketTask.CloseCode, reason: Data?) {
    lock.lock()
    let activeCallbacks: T3PreconnectedSocketCallbacks?
    if callbacks == nil {
      isCompleted = true
      timeoutWorkItem?.cancel()
      timeoutWorkItem = nil
      activeCallbacks = nil
    } else {
      activeCallbacks = callbacks
    }
    lock.unlock()
    activeCallbacks?.onClose(code, reason)
  }

  fileprivate func handleComplete(error: Error?) {
    lock.lock()
    isCompleted = true
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    let activeCallbacks = callbacks
    callbacks = nil
    lock.unlock()
    activeCallbacks?.onComplete(error)
  }
}

final class T3ConnectStartupPreconnect: @unchecked Sendable {
  static let shared = T3ConnectStartupPreconnect()

  private static let preconnectTTL: TimeInterval = 6.0
  private static let warmTlsTimeout: TimeInterval = 4.0
  private static let log = OSLog(subsystem: "com.bottega.mobile", category: .pointsOfInterest)

  private let lock = NSLock()
  private var started = false
  private var generation: UInt64 = 0
  private var preconnectedByKey: [T3ConnectPreconnectRequestKey: T3PreconnectedWebSocket] = [:]
  private var preconnectedByTaskId: [ObjectIdentifier: T3PreconnectedWebSocket] = [:]
  private var warmTlsTasks: [ObjectIdentifier: URLSessionDataTask] = [:]
  private let delegateQueue: OperationQueue = {
    let queue = OperationQueue()
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  private var session: URLSession?

  private init() {}

  func start() {
    let launchGeneration: UInt64? = withLock {
      if started { return nil }
      started = true
      return generation
    }
    guard let launchGeneration else { return }

    DispatchQueue.global(qos: .userInitiated).async { [self] in
      let cachedAccountRaw = Self.readSecureStoreItem(key: T3ConnectPreconnectConstants.cachedAccountKey)
      guard let cachedAccountRaw else { return }
      let catalogRaw = Self.readSecureStoreItem(key: T3ConnectPreconnectConstants.connectionCatalogKey)
      guard let catalogRaw else { return }

      let dpopJwk = Self.readSecureStoreItem(key: T3ConnectPreconnectConstants.dpopProofKeyStorageKey)
        .flatMap(T3ConnectPreconnectPlanner.decodePrivateJwk)
      let dpopThumbprint = dpopJwk.flatMap(T3ConnectPreconnectDpop.thumbprint)

      let nowEpochMs = Date().timeIntervalSince1970 * 1000
      let actions = T3ConnectPreconnectPlanner.plan(
        cachedAccountRaw: cachedAccountRaw,
        catalogRaw: catalogRaw,
        dpopKeyThumbprint: dpopThumbprint,
        nowEpochMs: nowEpochMs
      )
      guard !actions.isEmpty else { return }

      let session = self.getOrCreateSession()
      let nowSeconds = Int(nowEpochMs / 1000)

      for action in actions {
        switch action {
        case .preconnectWebSocket(_, let wsUrl, let htuUrl, let accessToken, _):
          guard let dpopJwk,
            let proof = T3ConnectPreconnectDpop.createProof(
              method: "GET",
              htu: htuUrl,
              accessToken: accessToken,
              jwk: dpopJwk,
              iat: nowSeconds
            )
          else {
            continue
          }
          let authorization = "DPoP \(accessToken)"
          guard let requestKey = T3ConnectPreconnectRequestKey(url: wsUrl, authorization: authorization) else {
            continue
          }
          var request = URLRequest(url: wsUrl)
          request.setValue(authorization, forHTTPHeaderField: "Authorization")
          request.setValue(proof, forHTTPHeaderField: "DPoP")

          let task = session.webSocketTask(with: request)
          task.maximumMessageSize = 128 * 1024 * 1024
          let taskId = ObjectIdentifier(task)
          let entry = T3PreconnectedWebSocket(task: task, ttl: Self.preconnectTTL) { [weak self] in
            self?.removeEntry(forKey: requestKey, taskId: taskId)
          }
          // Abort registration if sign-out invalidated this launch generation while reading Keychain or signing.
          let registered: Bool = self.withLock {
            guard self.generation == launchGeneration else { return false }
            self.preconnectedByKey[requestKey] = entry
            self.preconnectedByTaskId[taskId] = entry
            return true
          }
          guard registered else {
            _ = entry.cancelIfUnclaimed()
            return
          }
          os_signpost(.event, log: Self.log, name: "ConnectPreconnect", "Started native DPoP WS preconnect")
          task.resume()

        case .warmTls(_, let descriptorUrl):
          var request = URLRequest(url: descriptorUrl)
          request.httpMethod = "GET"
          request.timeoutInterval = Self.warmTlsTimeout
          request.cachePolicy = .reloadIgnoringLocalCacheData
          var createdTask: URLSessionDataTask?
          let task = session.dataTask(with: request) { [weak self] _, _, _ in
            guard let self, let task = createdTask else { return }
            self.withLock { _ = self.warmTlsTasks.removeValue(forKey: ObjectIdentifier(task)) }
          }
          createdTask = task
          let taskId = ObjectIdentifier(task)
          let registered: Bool = self.withLock {
            guard self.generation == launchGeneration else { return false }
            self.warmTlsTasks[taskId] = task
            return true
          }
          guard registered else { return }
          os_signpost(.event, log: Self.log, name: "ConnectPreconnect", "Started native TLS warm-up")
          task.resume()
        }
      }
    }
  }

  /// Claims a matching preconnected Connect socket for `T3WebSocketModule` and binds its lifecycle callbacks.
  func claimIfAvailable(
    url: URL,
    protocols: [String],
    headers: [String: String]?,
    delegateQueue: OperationQueue,
    onBindTask: (URLSessionWebSocketTask) -> Void,
    callbacks: T3PreconnectedSocketCallbacks
  ) -> Bool {
    guard protocols.isEmpty,
      let headers,
      let authorization = headers.first(where: { $0.key.lowercased() == "authorization" })?.value,
      let key = T3ConnectPreconnectRequestKey(url: url, authorization: authorization)
    else {
      return false
    }
    let candidate: T3PreconnectedWebSocket? = withLock {
      preconnectedByKey.removeValue(forKey: key)
    }
    guard let candidate else { return false }
    if Date().timeIntervalSince(candidate.startedAt) > Self.preconnectTTL {
      _ = candidate.cancelIfUnclaimed()
      withLock { _ = preconnectedByTaskId.removeValue(forKey: ObjectIdentifier(candidate.task)) }
      return false
    }
    onBindTask(candidate.task)
    guard let outcome = candidate.attach(callbacks: callbacks) else {
      withLock { _ = preconnectedByTaskId.removeValue(forKey: ObjectIdentifier(candidate.task)) }
      return false
    }
    os_signpost(.event, log: Self.log, name: "ConnectPreconnect", "Claimed native DPoP WS preconnect")
    if outcome == .alreadyOpen {
      let task = candidate.task
      delegateQueue.addOperation {
        callbacks.onOpen(task)
      }
    }
    return true
  }

  func cancelAll() {
    let (unclaimed, warmTasks): ([T3PreconnectedWebSocket], [URLSessionDataTask]) = withLock {
      generation &+= 1
      let values = Array(preconnectedByKey.values)
      preconnectedByKey.removeAll()
      let tlsTasks = Array(warmTlsTasks.values)
      warmTlsTasks.removeAll()
      return (values, tlsTasks)
    }
    for task in warmTasks {
      task.cancel()
    }
    for socket in unclaimed {
      if socket.cancelIfUnclaimed() {
        withLock { _ = preconnectedByTaskId.removeValue(forKey: ObjectIdentifier(socket.task)) }
      }
    }
  }

  private func getOrCreateSession() -> URLSession {
    withLock {
      if let existing = session { return existing }
      let configuration = URLSessionConfiguration.default
      configuration.protocolClasses = []
      configuration.waitsForConnectivity = false
      configuration.httpMaximumConnectionsPerHost = 6
      configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
      let created = URLSession(
        configuration: configuration,
        delegate: PreconnectSessionDelegate(owner: self),
        delegateQueue: delegateQueue
      )
      session = created
      return created
    }
  }

  private func removeEntry(forKey key: T3ConnectPreconnectRequestKey, taskId: ObjectIdentifier) {
    withLock {
      if let existing = preconnectedByKey[key], ObjectIdentifier(existing.task) == taskId {
        preconnectedByKey.removeValue(forKey: key)
      }
      preconnectedByTaskId.removeValue(forKey: taskId)
    }
  }

  fileprivate func didOpen(task: URLSessionWebSocketTask) {
    let entry = withLock { preconnectedByTaskId[ObjectIdentifier(task)] }
    entry?.handleOpen()
  }

  fileprivate func didClose(
    task: URLSessionWebSocketTask,
    code: URLSessionWebSocketTask.CloseCode,
    reason: Data?
  ) {
    let entry = withLock { preconnectedByTaskId[ObjectIdentifier(task)] }
    entry?.handleClose(code: code, reason: reason)
  }

  fileprivate func didComplete(task: URLSessionTask, error: Error?) {
    let taskId = ObjectIdentifier(task)
    let entry: T3PreconnectedWebSocket? = withLock {
      let found = preconnectedByTaskId.removeValue(forKey: taskId)
      if let found {
        preconnectedByKey = preconnectedByKey.filter { $0.value !== found }
      }
      return found
    }
    entry?.handleComplete(error: error)
  }

  private func withLock<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }

  /// Reads an item persisted by `expo-secure-store` (trying `"app:no-auth"` first, then legacy `"app"`).
  private static func readSecureStoreItem(key: String) -> String? {
    let encodedKey = Data(key.utf8)
    for service in ["app:no-auth", "app"] {
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrGeneric as String: encodedKey,
        kSecAttrAccount as String: encodedKey,
        kSecMatchLimit as String: kSecMatchLimitOne,
        kSecReturnData as String: kCFBooleanTrue as Any,
      ]
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &item)
      if status == errSecSuccess,
        let data = item as? Data,
        let value = String(data: data, encoding: .utf8)
      {
        return value
      }
    }
    return nil
  }
}

private final class PreconnectSessionDelegate: NSObject, URLSessionWebSocketDelegate {
  weak var owner: T3ConnectStartupPreconnect?

  init(owner: T3ConnectStartupPreconnect) {
    self.owner = owner
  }

  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didOpenWithProtocol protocol: String?
  ) {
    owner?.didOpen(task: webSocketTask)
  }

  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
    reason: Data?
  ) {
    owner?.didClose(task: webSocketTask, code: closeCode, reason: reason)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    owner?.didComplete(task: task, error: error)
  }
}

public final class T3ConnectPreconnectSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    T3ConnectStartupPreconnect.shared.start()
    return true
  }
}
