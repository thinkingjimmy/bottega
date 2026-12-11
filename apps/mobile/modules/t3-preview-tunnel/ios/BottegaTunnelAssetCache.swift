// [INPUT]: Plain HTTP GET requests for immutable Open Artifact static bundles and their raw pre-host-swap HTTP/1.1 responses.
// [OUTPUT]: Port-agnostic persistent disk cache (scoped per environmentId, bounded LRU), SHA-256 digest validation for derived Bottega bundles, and sanitized-header HTTP response builder.
// [POS]: Serves verified Open Artifact Shell and Editor JS/CSS/WASM/font bundles locally in <1ms across app and host restarts without allowing unrelated services to poison or inject headers.
// [PROTOCOL]: Update this header when making changes.

import CryptoKit
import Foundation

/// Persistent, port-agnostic disk cache for verified immutable `/_open-artifacts/.../assets/...`
/// (and legacy `/_open-artifact/.../assets/...`) HTTP responses. Only verified Open Artifact
/// service ports may read or write this cache.
final class BottegaTunnelAssetCache: @unchecked Sendable {
  static let maxEntryBytes = 20 * 1024 * 1024
  static let maxDiskBytes = 80 * 1024 * 1024

  static let shared: BottegaTunnelAssetCache = {
    let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory())
    return BottegaTunnelAssetCache(directory: base.appendingPathComponent("t3-preview-asset-cache"))
  }()

  private let directory: URL
  private let ioQueue = DispatchQueue(label: "com.bottega.preview-asset-cache", qos: .utility)
  private let lock = NSLock()
  private var memoryHits: [String: Data] = [:]
  private var memoryBytes = 0
  private let maxMemoryBytes = 12 * 1024 * 1024

  init(directory: URL) {
    self.directory = directory
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }

  /// Only content-addressed immutable static assets under `/_open-artifacts/` or `/_open-artifact/` are eligible.
  static func isCacheableAssetPath(_ path: String) -> Bool {
    guard path.hasPrefix("/_open-artifacts/") || path.hasPrefix("/_open-artifact/"),
      !path.contains(".."),
      !path.contains("?"),
      path.contains("/assets/")
    else {
      return false
    }
    return true
  }

  /// Extracts the expected 64-hex lowercase SHA-256 digest from Bottega's derived shell/editor
  /// bundle names (`bottega-<kind>-<64-hex>.js`), or `nil` for other asset paths.
  static func contentHashedBottegaDigest(_ path: String) -> String? {
    guard isCacheableAssetPath(path),
      let filename = path.split(separator: "/").last,
      filename.hasPrefix("bottega-"),
      filename.hasSuffix(".js")
    else {
      return nil
    }
    let stem = filename.dropLast(3)
    guard let dash = stem.lastIndex(of: "-") else { return nil }
    let digest = stem[stem.index(after: dash)...]
    guard digest.count == 64,
      digest.allSatisfy({ ($0 >= "0" && $0 <= "9") || ($0 >= "a" && $0 <= "f") })
    else {
      return nil
    }
    return String(digest)
  }

  /// Open Artifact Shell and Editor HTML entry pages get `Connection: close` so the WebView opens
  /// fresh loopback sockets for their immutable `/_open-artifacts/.../assets/*` subresources.
  static func isArtifactHtmlEntryPath(_ path: String) -> Bool {
    let clean = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
    if clean.hasPrefix("/a/art_") && !clean.dropFirst("/a/".count).contains("/") {
      return true
    }
    let parts = clean.split(separator: "/")
    // Editor mount root: `/<type>/<32-hex>/`
    if parts.count == 2, parts[1].count == 32, parts[1].allSatisfy({ $0.isHexDigit }) {
      let type = parts[0]
      return type == "design" || type == "docs" || type == "slides" || type == "sheets"
        || type == "whiteboard" || type == "data" || type == "motion" || type == "design-system"
    }
    return false
  }

  /// Parses an HTTP/1.1 request head (`\r\n\r\n` terminated). Returns `nil` if incomplete.
  struct ParsedRequestHead {
    let method: String
    let path: String
    let headerEnd: Int
    let wantsClose: Bool
    let hasRangeOrUpgrade: Bool
  }

  static func parseRequestHead(_ data: Data) -> ParsedRequestHead? {
    let separator = Data([0x0d, 0x0a, 0x0d, 0x0a])
    guard let range = data.range(of: separator) else { return nil }
    let headerText = String(decoding: data[..<range.lowerBound], as: UTF8.self)
    let lines = headerText.components(separatedBy: "\r\n")
    guard let requestLine = lines.first else { return nil }
    let tokens = requestLine.split(separator: " ")
    guard tokens.count >= 3 else { return nil }
    let method = String(tokens[0])
    let path = String(tokens[1])
    var wantsClose = tokens[2] == "HTTP/1.0"
    var hasRangeOrUpgrade = false
    for line in lines.dropFirst() {
      let lower = line.lowercased()
      if lower.hasPrefix("connection:") {
        if lower.contains("close") { wantsClose = true }
        if lower.contains("upgrade") { hasRangeOrUpgrade = true }
      } else if lower.hasPrefix("range:") || lower.hasPrefix("upgrade:") {
        hasRangeOrUpgrade = true
      }
    }
    return ParsedRequestHead(
      method: method,
      path: path,
      headerEnd: range.upperBound,
      wantsClose: wantsClose,
      hasRangeOrUpgrade: hasRangeOrUpgrade
    )
  }

  /// Rewrites or injects `Connection: close` on a plain HTTP request header block.
  static func withConnectionClose(_ requestData: Data, headerEnd: Int) -> Data {
    let head = String(decoding: requestData[..<(headerEnd - 4)], as: UTF8.self)
    var lines = head.components(separatedBy: "\r\n")
    var replaced = false
    for index in 1..<lines.count {
      if lines[index].lowercased().hasPrefix("connection:") {
        lines[index] = "Connection: close"
        replaced = true
      }
    }
    if !replaced {
      lines.append("Connection: close")
    }
    var out = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
    if headerEnd < requestData.count {
      out.append(requestData[headerEnd...])
    }
    return out
  }

  func lookup(environmentId: String, path: String) -> Data? {
    let key = cacheKey(environmentId: environmentId, path: path)
    if let cached = lock.withLock({ memoryHits[key] }) {
      return cached
    }
    let fileUrl = directory.appendingPathComponent(key)
    guard let data = try? Data(contentsOf: fileUrl), !data.isEmpty else { return nil }
    ioQueue.async {
      try? FileManager.default.setAttributes(
        [.modificationDate: Date()],
        ofItemAtPath: fileUrl.path
      )
    }
    rememberInMemory(key: key, data: data)
    return data
  }

  func store(environmentId: String, path: String, responseData: Data) {
    guard !responseData.isEmpty, responseData.count <= Self.maxEntryBytes else { return }
    let key = cacheKey(environmentId: environmentId, path: path)
    rememberInMemory(key: key, data: responseData)
    let target = directory.appendingPathComponent(key)
    ioQueue.async { [directory] in
      try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let tmp = directory.appendingPathComponent("\(key).\(UUID().uuidString).tmp")
      do {
        try responseData.write(to: tmp, options: .atomic)
        if FileManager.default.fileExists(atPath: target.path) {
          try? FileManager.default.removeItem(at: target)
        }
        try FileManager.default.moveItem(at: tmp, to: target)
      } catch {
        try? FileManager.default.removeItem(at: tmp)
      }
      Self.pruneIfNeeded(directory: directory)
    }
  }

  /// Waits for queued background disk writes to finish (used by host-side unit tests).
  func flushPendingWrites() {
    ioQueue.sync {}
  }

  /// Normalizes a cached sanitized response's `Connection` header for the requesting client.
  static func responseForClient(_ cached: Data, closeAfter: Bool) -> Data {
    let separator = Data([0x0d, 0x0a, 0x0d, 0x0a])
    guard let range = cached.range(of: separator) else { return cached }
    let desiredConnection = closeAfter ? "Connection: close" : "Connection: keep-alive"
    let head = String(decoding: cached[..<range.lowerBound], as: UTF8.self)
    var lines = head.components(separatedBy: "\r\n")
    var replacedConnection = false
    for index in 1..<lines.count {
      if lines[index].lowercased().hasPrefix("connection:") {
        lines[index] = desiredConnection
        replacedConnection = true
      }
    }
    if !replacedConnection {
      lines.append(desiredConnection)
    }
    var out = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
    out.append(cached[range.upperBound...])
    return out
  }

  static func sha256Hex(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  }

  private func rememberInMemory(key: String, data: Data) {
    guard data.count <= 4 * 1024 * 1024 else { return }
    lock.withLock {
      if memoryHits[key] != nil { return }
      while memoryBytes + data.count > maxMemoryBytes, let firstKey = memoryHits.keys.first {
        if let removed = memoryHits.removeValue(forKey: firstKey) {
          memoryBytes -= removed.count
        }
      }
      memoryHits[key] = data
      memoryBytes += data.count
    }
  }

  private func cacheKey(environmentId: String, path: String) -> String {
    Self.sha256Hex(Data("\(environmentId)\0\(path)".utf8))
  }

  private static func pruneIfNeeded(directory: URL) {
    guard let urls = try? FileManager.default.contentsOfDirectory(
      at: directory,
      includingPropertiesForKeys: [.fileSizeKey, .contentModificationDateKey],
      options: [.skipsHiddenFiles]
    ) else {
      return
    }
    var entries: [(url: URL, size: Int, mtime: Date)] = []
    var total = 0
    for url in urls where !url.pathExtension.elementsEqual("tmp") {
      guard let values = try? url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey]),
        let size = values.fileSize
      else { continue }
      entries.append((url, size, values.contentModificationDate ?? .distantPast))
      total += size
    }
    guard total > maxDiskBytes else { return }
    entries.sort { $0.mtime < $1.mtime }
    for entry in entries {
      if total <= maxDiskBytes * 3 / 4 { break }
      try? FileManager.default.removeItem(at: entry.url)
      total -= entry.size
    }
  }
}

/// Tees raw pre-host-swap HTTP response bytes on a cache-miss asset stream, verifies SHA-256 on
/// content-hashed Bottega bundles before host rewriting, strips non-allowlisted headers, and
/// persists only safe headers + asset body once `Content-Length` bytes arrive.
final class BottegaAssetResponseTee {
  private struct ParsedHeaders {
    let bodyOffset: Int
    let contentLength: Int
    let safeHeaders: [String]
  }

  private let cache: BottegaTunnelAssetCache
  private let environmentId: String
  private let path: String
  private let transformBodyForStorage: (Data) -> Data
  private var buffer = Data()
  private var parsed: ParsedHeaders?
  private var finished = false

  init(
    cache: BottegaTunnelAssetCache,
    environmentId: String,
    path: String,
    transformBodyForStorage: @escaping (Data) -> Data = { $0 }
  ) {
    self.cache = cache
    self.environmentId = environmentId
    self.path = path
    self.transformBodyForStorage = transformBodyForStorage
  }

  func appendRaw(_ chunk: Data) {
    guard !finished, !chunk.isEmpty else { return }
    buffer.append(chunk)

    if parsed == nil {
      let separator = Data([0x0d, 0x0a, 0x0d, 0x0a])
      if let range = buffer.range(of: separator) {
        let expectedDigest = BottegaTunnelAssetCache.contentHashedBottegaDigest(path)
        guard let headers = Self.validateAndExtractSafeHeaders(
          headerData: Data(buffer[..<range.lowerBound]),
          bodyOffset: range.upperBound,
          allowWithoutImmutableHeader: expectedDigest != nil
        ) else {
          abort()
          return
        }
        guard headers.bodyOffset <= BottegaTunnelAssetCache.maxEntryBytes,
          headers.contentLength <= BottegaTunnelAssetCache.maxEntryBytes - headers.bodyOffset
        else {
          abort()
          return
        }
        parsed = headers
      } else if buffer.count > 16 * 1024 {
        abort()
        return
      }
    }

    if let headers = parsed {
      let expectedTotal = headers.bodyOffset + headers.contentLength
      if buffer.count >= expectedTotal {
        let rawBody = Data(buffer[headers.bodyOffset..<expectedTotal])
        if let expectedDigest = BottegaTunnelAssetCache.contentHashedBottegaDigest(path),
          BottegaTunnelAssetCache.sha256Hex(rawBody) != expectedDigest
        {
          abort()
          return
        }
        let storedBody = transformBodyForStorage(rawBody)
        guard storedBody.count == rawBody.count else {
          abort()
          return
        }
        var lines = ["HTTP/1.1 200 OK"]
        lines.append(contentsOf: headers.safeHeaders)
        lines.append("Cache-Control: public, max-age=31536000, immutable")
        lines.append("Content-Length: \(storedBody.count)")
        var sanitized = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
        sanitized.append(storedBody)
        cache.store(environmentId: environmentId, path: path, responseData: sanitized)
        abort()
      }
    }
  }

  private func abort() {
    finished = true
    buffer = Data()
  }

  private static let allowedHeaderNames: Set<String> = [
    "content-type",
    "x-content-type-options",
    "referrer-policy",
    "etag",
  ]

  private static func validateAndExtractSafeHeaders(
    headerData: Data,
    bodyOffset: Int,
    allowWithoutImmutableHeader: Bool
  ) -> ParsedHeaders? {
    let text = String(decoding: headerData, as: UTF8.self)
    let lines = text.components(separatedBy: "\r\n")
    guard let statusLine = lines.first,
      statusLine.hasPrefix("HTTP/1.1 200") || statusLine.hasPrefix("HTTP/1.0 200")
    else {
      return nil
    }
    var immutable = allowWithoutImmutableHeader
    var contentLength: Int?
    var safeHeaders: [String] = []
    for line in lines.dropFirst() {
      guard let colon = line.firstIndex(of: ":") else { continue }
      let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
      let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
      if name == "cache-control" && value.lowercased().contains("immutable") {
        immutable = true
      } else if name == "content-length" {
        contentLength = Int(value)
      } else if name == "transfer-encoding" || name == "content-encoding" {
        return nil
      } else if allowedHeaderNames.contains(name) {
        safeHeaders.append("\(line[..<colon]): \(value)")
      }
    }
    guard immutable, let contentLength, contentLength > 0 else { return nil }
    return ParsedHeaders(
      bodyOffset: bodyOffset,
      contentLength: contentLength,
      safeHeaders: safeHeaders
    )
  }
}
