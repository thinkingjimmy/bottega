/**
 * [INPUT]: Persisted cached Connect account JSON, connection catalog JSON, DPoP P-256 private JWK JSON, and WebSocket upgrade URLs.
 * [OUTPUT]: Pure Swift Connect preconnect planner, RFC 7638/9449 ES256 DPoP JWT signer, and normalized WebSocket request matcher.
 * [POS]: Foundation+CryptoKit core used by iOS AppDelegate startup preconnect and verified directly by Swift unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import CryptoKit
import Foundation

enum T3ConnectPreconnectConstants {
  static let cachedAccountKey = "bottega.connect.cached-account.v1"
  static let connectionCatalogKey = "t3code.connection-catalog.v1"
  static let dpopProofKeyStorageKey = "t3code.cloud.dpop-proof-key"
  static let orchestrationProtocolVersion = 2
  static let orchestrationProtocolQueryParam = "orchestrationProtocol"
  static let clientCapabilitiesQueryParam = "clientCapabilities"
  static let clientCapabilitiesValue = "settingsSecretReferences,httpUsageLimitSources"
  static let framePartsQueryParam = "frameParts"
  static let framePartsValue = "1"
  static let ackWindowQueryParam = "ackWindow"
  static let ackWindowValue = "4"
  /// Match client-runtime's 60s DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS.
  static let tokenRefreshSkewMs: Double = 60_000
  static let maxPreconnectHosts = 4
}

struct T3ConnectPreconnectRequestKey: Hashable, Sendable {
  let scheme: String
  let host: String
  let port: Int?
  let path: String
  let queryItems: [String]
  let authorization: String

  init?(url: URL, authorization: String) {
    guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
      let scheme = components.scheme?.lowercased(),
      let host = components.host?.lowercased(),
      !host.isEmpty
    else {
      return nil
    }
    let normalizedPath = components.path.isEmpty ? "/" : components.path
    let normalizedQuery = (components.queryItems ?? [])
      .map { "\($0.name)=\($0.value ?? "")" }
      .sorted()
    self.scheme = scheme
    self.host = host
    self.port = components.port
    self.path = normalizedPath
    self.queryItems = normalizedQuery
    self.authorization = authorization
  }
}

struct T3ConnectDpopPrivateJwk: Decodable, Sendable {
  let kty: String
  let crv: String
  let x: String
  let y: String
  let d: String
}

enum T3ConnectPreconnectPlanAction: Equatable, Sendable {
  case preconnectWebSocket(
    environmentId: String,
    wsUrl: URL,
    htuUrl: String,
    accessToken: String,
    dpopThumbprint: String
  )
  case warmTls(
    environmentId: String,
    descriptorUrl: URL
  )
}

enum T3ConnectPreconnectDpop {
  static func base64UrlEncode(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  static func base64UrlDecode(_ value: String) -> Data? {
    var base64 = value
      .replacingOccurrences(of: "-", with: "+")
      .replacingOccurrences(of: "_", with: "/")
    let remainder = base64.count % 4
    if remainder > 0 {
      base64.append(String(repeating: "=", count: 4 - remainder))
    }
    return Data(base64Encoded: base64)
  }

  static func sha256Base64Url(_ data: Data) -> String {
    base64UrlEncode(Data(SHA256.hash(data: data)))
  }

  /// RFC 7638 thumbprint over required EC JWK members in lexicographic order.
  static func thumbprint(for jwk: T3ConnectDpopPrivateJwk) -> String? {
    guard jwk.kty == "EC", jwk.crv == "P-256", !jwk.x.isEmpty, !jwk.y.isEmpty else {
      return nil
    }
    let canonical: [String: String] = [
      "crv": jwk.crv,
      "kty": jwk.kty,
      "x": jwk.x,
      "y": jwk.y,
    ]
    guard let data = try? encodeCanonicalJson(canonical) else { return nil }
    return sha256Base64Url(data)
  }

  static func createProof(
    method: String,
    htu: String,
    accessToken: String,
    jwk: T3ConnectDpopPrivateJwk,
    iat: Int,
    jti: String = UUID().uuidString.lowercased()
  ) -> String? {
    guard jwk.kty == "EC",
      jwk.crv == "P-256",
      let privateScalar = base64UrlDecode(jwk.d),
      privateScalar.count == 32,
      let privateKey = try? P256.Signing.PrivateKey(rawRepresentation: privateScalar)
    else {
      return nil
    }

    let header: [String: Any] = [
      "alg": "ES256",
      "jwk": [
        "crv": jwk.crv,
        "kty": jwk.kty,
        "x": jwk.x,
        "y": jwk.y,
      ],
      "typ": "dpop+jwt",
    ]
    let payload: [String: Any] = [
      "ath": sha256Base64Url(Data(accessToken.utf8)),
      "htm": method.uppercased(),
      "htu": htu,
      "iat": iat,
      "jti": jti,
    ]
    guard let headerData = try? encodeCanonicalJson(header),
      let payloadData = try? encodeCanonicalJson(payload)
    else {
      return nil
    }
    let signingInput = "\(base64UrlEncode(headerData)).\(base64UrlEncode(payloadData))"
    guard let signature = try? privateKey.signature(for: Data(signingInput.utf8)) else {
      return nil
    }
    return "\(signingInput).\(base64UrlEncode(signature.rawRepresentation))"
  }

  private static func encodeCanonicalJson(_ object: Any) throws -> Data {
    try JSONSerialization.data(
      withJSONObject: object,
      options: [.sortedKeys, .withoutEscapingSlashes]
    )
  }
}

enum T3ConnectPreconnectPlanner {
  private struct CachedAccountDocument: Decodable {
    let accountId: String
  }

  private struct CatalogRoute: Decodable {
    let _tag: String
  }

  private struct CatalogTarget: Decodable {
    let _tag: String
    let environmentId: String
    let routes: [CatalogRoute]?
  }

  private struct CatalogEndpoint: Decodable {
    let httpBaseUrl: String
    let wsBaseUrl: String
  }

  private struct CatalogDescriptor: Decodable {
    let orchestrationProtocolVersion: Int?
  }

  private struct CatalogRemoteDpopToken: Decodable {
    let environmentId: String
    let accountId: String?
    let endpoint: CatalogEndpoint
    let accessToken: String
    let expiresAtEpochMs: Double
    let dpopThumbprint: String
    let descriptor: CatalogDescriptor?
  }

  private struct CatalogDocument: Decodable {
    let targets: [CatalogTarget]
    let remoteDpopTokens: [CatalogRemoteDpopToken]
    let disabledEnvironmentIds: [String]?
    let removedEnvironmentIds: [String]?
  }

  static func decodePrivateJwk(_ raw: String) -> T3ConnectDpopPrivateJwk? {
    guard let data = raw.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(T3ConnectDpopPrivateJwk.self, from: data)
  }

  static func buildConnectWebSocketUrl(wsBaseUrl: String) -> URL? {
    let trimmed = wsBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    guard var components = URLComponents(string: "\(trimmed)/ws"),
      components.scheme?.lowercased() == "wss",
      let host = components.host,
      !host.isEmpty
    else {
      return nil
    }
    components.queryItems = [
      URLQueryItem(
        name: T3ConnectPreconnectConstants.orchestrationProtocolQueryParam,
        value: String(T3ConnectPreconnectConstants.orchestrationProtocolVersion)
      ),
      URLQueryItem(
        name: T3ConnectPreconnectConstants.clientCapabilitiesQueryParam,
        value: T3ConnectPreconnectConstants.clientCapabilitiesValue
      ),
      URLQueryItem(
        name: T3ConnectPreconnectConstants.framePartsQueryParam,
        value: T3ConnectPreconnectConstants.framePartsValue
      ),
      URLQueryItem(
        name: T3ConnectPreconnectConstants.ackWindowQueryParam,
        value: T3ConnectPreconnectConstants.ackWindowValue
      ),
    ]
    return components.url
  }

  static func buildNormalizedWsHtu(httpBaseUrl: String) -> String? {
    let trimmed = httpBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    guard var components = URLComponents(string: "\(trimmed)/ws"),
      components.scheme?.lowercased() == "https",
      let host = components.host,
      !host.isEmpty
    else {
      return nil
    }
    components.query = nil
    components.fragment = nil
    return components.string
  }

  static func buildDescriptorUrl(httpBaseUrl: String) -> URL? {
    let trimmed = httpBaseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    guard let url = URL(string: "\(trimmed)/.well-known/t3/environment"),
      url.scheme?.lowercased() == "https",
      let host = url.host,
      !host.isEmpty
    else {
      return nil
    }
    return url
  }

  /// Plans native cold-start actions strictly for enabled, non-removed Connect hosts belonging to
  /// the cached signed-in account over HTTPS/WSS.
  static func plan(
    cachedAccountRaw: String?,
    catalogRaw: String?,
    dpopKeyThumbprint: String?,
    nowEpochMs: Double,
    maxHosts: Int = T3ConnectPreconnectConstants.maxPreconnectHosts
  ) -> [T3ConnectPreconnectPlanAction] {
    guard let cachedAccountRaw,
      let accountData = cachedAccountRaw.data(using: .utf8),
      let cachedAccount = try? JSONDecoder().decode(CachedAccountDocument.self, from: accountData),
      !cachedAccount.accountId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
      let catalogRaw,
      let catalogData = catalogRaw.data(using: .utf8),
      let catalog = try? JSONDecoder().decode(CatalogDocument.self, from: catalogData)
    else {
      return []
    }

    let disabled = Set(catalog.disabledEnvironmentIds ?? [])
    let removed = Set(catalog.removedEnvironmentIds ?? [])
    let enabledRelayEnvironmentIds = Set(
      catalog.targets.compactMap { target -> String? in
        guard !disabled.contains(target.environmentId), !removed.contains(target.environmentId) else {
          return nil
        }
        let isRelayTarget =
          target._tag == "RelayConnectionTarget"
          || (target.routes?.contains { $0._tag == "RelayConnectionRoute" } ?? false)
        return isRelayTarget ? target.environmentId : nil
      }
    )
    if enabledRelayEnvironmentIds.isEmpty { return [] }

    var actions: [T3ConnectPreconnectPlanAction] = []
    var seen = Set<String>()

    for token in catalog.remoteDpopTokens {
      guard actions.count < maxHosts else { break }
      guard enabledRelayEnvironmentIds.contains(token.environmentId),
        seen.insert(token.environmentId).inserted,
        token.accountId == cachedAccount.accountId
      else {
        continue
      }

      let hasValidToken =
        !token.accessToken.isEmpty
        && token.expiresAtEpochMs > nowEpochMs + T3ConnectPreconnectConstants.tokenRefreshSkewMs
      let protocolMatches =
        token.descriptor?.orchestrationProtocolVersion
        == T3ConnectPreconnectConstants.orchestrationProtocolVersion
      let keyMatches =
        dpopKeyThumbprint != nil && dpopKeyThumbprint == token.dpopThumbprint

      if hasValidToken,
        protocolMatches,
        keyMatches,
        let wsUrl = buildConnectWebSocketUrl(wsBaseUrl: token.endpoint.wsBaseUrl),
        let htuUrl = buildNormalizedWsHtu(httpBaseUrl: token.endpoint.httpBaseUrl)
      {
        actions.append(
          .preconnectWebSocket(
            environmentId: token.environmentId,
            wsUrl: wsUrl,
            htuUrl: htuUrl,
            accessToken: token.accessToken,
            dpopThumbprint: token.dpopThumbprint
          )
        )
      } else if let descriptorUrl = buildDescriptorUrl(httpBaseUrl: token.endpoint.httpBaseUrl) {
        actions.append(
          .warmTls(
            environmentId: token.environmentId,
            descriptorUrl: descriptorUrl
          )
        )
      }
    }

    return actions
  }
}
