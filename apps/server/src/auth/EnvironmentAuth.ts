import {
  AuthAccessTokenType,
  AuthAccessWriteScope,
  AuthMcpClientAccess,
  AuthOrchestrationOperateScope,
  AuthAdministrativeClientScopes,
  AuthStandardClientScopes,
  CLOUD_CONNECT_SUBJECT,
  type AuthAccessTokenResult,
  type AuthBrowserSessionResult,
  type AuthClientMetadata,
  type AuthClientSession,
  type AuthConnectDevice,
  type AuthCreatePairingCredentialInput,
  type AuthEnvironmentScope,
  type AuthPairingLink,
  type AuthPairingCredentialResult,
  type AuthSessionState,
  authScopeResponse,
  type ServerAuthDescriptor,
  type ServerAuthSessionMethod,
  type AuthWebSocketTicketResult,
  type AuthWebSocketTicketUse,
  mcpClientScopes,
} from "@t3tools/contracts/auth";
import {
  type AuthSessionId,
  DpopFailureReason,
  type DpopFailureReason as DpopFailureReasonType,
} from "@t3tools/contracts/baseSchemas";
// bottega: The server and device list share the Connect session subject and refusal reasons.
import {
  ConnectPeerRefusalReason,
  type ConnectPeerRefusalReason as ConnectPeerRefusalReasonType,
} from "@t3tools/contracts/bottega";
import {
  EnvironmentAuthCredentialFailureReason,
  type EnvironmentAuthCredentialFailureReason as EnvironmentAuthCredentialFailureReasonType,
} from "@t3tools/contracts/environmentHttp";
// bottega: Share blocked peer matching between Connect mint and token exchange.
// bottega: Post-grant Connect peer policy lives in Bottega's own module.
import {
  makeConnectSignOut,
  makeNoticeDisconnect,
  type DisconnectOnNotice,
  type ConnectPeerExchangePolicy,
  type SignOutConnectDevice,
} from "../bottega/connectPeerAccess.ts";
// bottega: Stamp each Connect mint with the relay's login and access check.
import { makeConnectMintGuard } from "../bottega/connectMint.ts";
import { ConnectCheckPending, type ConnectHostChecks } from "../bottega/connectHostChecks.ts";
// bottega: Allow Connect DPoP tokens to renew directly on linked hosts.
import {
  authorizeConnectTokenRenewal,
  isRenewableDpopGrant,
  resolveConnectLinkBinding,
} from "../bottega/connectTokenRenewal.ts";
// bottega: Remote control off closes every Connect entrance and revokes access without touching device trust.
import {
  isRemoteControlOffMember,
  refuseConnectExchangeWhileOff,
  revokeConnectAccess as revokeConnectAccessFromStores,
} from "../bottega/remoteControl.ts";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import { encodeOAuthScope } from "@t3tools/shared/oauthScope";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Hash from "effect/Hash";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as HttpServerRequest from "effect/http/HttpServerRequest";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ServerConfig from "../config.ts";
import * as EnvironmentAuthPolicy from "./EnvironmentAuthPolicy.ts";
import * as PairingGrantStore from "./PairingGrantStore.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as SessionStore from "./SessionStore.ts";
import { REUSABLE_DEV_SESSION_EXPIRES_AT, resolveReusableDevAuth } from "./ReusableDevAuth.ts";
import { verifyRequestDpopProof } from "./dpop.ts";
import { DESKTOP_RENDERER_ORIGINS } from "../httpCors.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedLimits from "../policy/managedLimits.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import {
  MCP_APPROVAL_SUBJECT_PREFIX,
  PEER_LINK_PAIRING_SUBJECT_PREFIX,
} from "../persistence/AuthPairingLinks.ts";
import { requestUrl } from "../requestUrl.ts";

const DEFAULT_SESSION_SUBJECT = "cli-issued-session";
export const INTERNAL_ADMINISTRATIVE_BOOTSTRAP_SUBJECT = "administrative-bootstrap";
/** Sessions and pairing links T3 Connect minted for a device signed in to the linked account. */
// bottega: Keep the subject available to server callers.
export { CLOUD_CONNECT_SUBJECT };

export interface IssuedPairingLink {
  readonly id: string;
  readonly credential: string;
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
  readonly subject: string;
  readonly label?: string;
  readonly createdAt: DateTime.Utc;
  readonly expiresAt: DateTime.Utc;
}

export interface IssuedBearerSession {
  readonly sessionId: AuthSessionId;
  readonly token: string;
  readonly method: "bearer-access-token";
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
  readonly subject: string;
  readonly client: AuthClientMetadata;
  readonly expiresAt: DateTime.Utc;
}

// MCP client tokens are restricted to /mcp; HTTP API and WebSocket RPC would bypass their access cap.
const MCP_CLIENT_SUBJECT = "mcp-client";
const MCP_CLIENT_SESSION_TTL = Duration.days(30);
// A peer link's session moves back out to its full lifetime when a call finds it this far
// short, so a used link never expires and a busy one writes at most once per step.
const PEER_LINK_RENEWAL_STEP = Duration.days(1);

// A device pairing with its DPoP key renews the session itself, so the token can be short and
// the device stays signed in while used. One idle for the whole window pairs again.
const RENEWABLE_ACCESS_TOKEN_TTL = Duration.hours(1);
const RENEWABLE_SESSION_WINDOW = Duration.days(30);
const PAIRING_LINK_SUBJECT = "one-time-token";

// Bottega Connect logins last 50 to 60 minutes, so apps that signed in together do not all ask the relay
// for new ones together. Fixed per device, never random per login: a device can hold two logins, and
// the app and `SessionStore.awaitInvalidation` rely on the newest ending last. If an older one
// outlived it, the app would not renew and the host would close the socket.
const connectSessionTtl = (proofKeyThumbprint: string) =>
  Duration.seconds(3_600 - ((Hash.string(proofKeyThumbprint) >>> 0) % 601));

export interface McpClientSession {
  readonly sessionId: AuthSessionId;
  readonly label: string;
  readonly access: AuthMcpClientAccess;
  /** Another T3 Code environment's link, whose work here stays within it. */
  readonly peerLink: boolean;
  // bottega: The issuing host recorded the linking computer when the grant was created.
  readonly peerEnvironmentId?: AuthClientMetadata["environmentId"];
  /** When a peer link's session ends unless it is used again; the linking side keeps this. */
  readonly linkExpiresAt?: DateTime.Utc;
}

/** What Connections calls a client session: its label, or its browser and system. */
export const clientSessionLabel = (client: AuthClientMetadata | undefined): string =>
  client?.label ??
  ([client?.browser, client?.os].filter((part) => part !== undefined).join(" on ") ||
    "Bottega client");

export interface AuthenticatedSession {
  // bottega: Only the accepting socket can vouch for the initial Base key exchange.
  readonly trustedBaseTransport?: boolean;
  // bottega: App availability is checked against the issuing session.
  readonly clientSurface?: AuthClientMetadata["surface"];
  readonly sessionId: AuthSessionId;
  readonly subject: string;
  readonly method: ServerAuthSessionMethod;
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
  readonly proofKeyThumbprint?: string;
  readonly expiresAt?: DateTime.DateTime;
}

const serverAuthInternalErrorContext = {
  cause: Schema.Defect(),
};

export class ServerAuthBootstrapCredentialValidationError extends Schema.TaggedError<ServerAuthBootstrapCredentialValidationError>()(
  "ServerAuthBootstrapCredentialValidationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to validate bootstrap credential.";
  }
}

export class ServerAuthSessionCredentialValidationError extends Schema.TaggedError<ServerAuthSessionCredentialValidationError>()(
  "ServerAuthSessionCredentialValidationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to validate session credential.";
  }
}

export class ServerAuthAuthenticatedSessionIssueError extends Schema.TaggedError<ServerAuthAuthenticatedSessionIssueError>()(
  "ServerAuthAuthenticatedSessionIssueError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to issue authenticated session.";
  }
}

export class ServerAuthAuthenticatedAccessTokenIssueError extends Schema.TaggedError<ServerAuthAuthenticatedAccessTokenIssueError>()(
  "ServerAuthAuthenticatedAccessTokenIssueError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to issue authenticated access token.";
  }
}

export class ServerAuthPairingLinkCreationError extends Schema.TaggedError<ServerAuthPairingLinkCreationError>()(
  "ServerAuthPairingLinkCreationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to create pairing link.";
  }
}

export class ServerAuthPairingLinksListError extends Schema.TaggedError<ServerAuthPairingLinksListError>()(
  "ServerAuthPairingLinksListError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to list pairing links.";
  }
}

export class ServerAuthPairingLinkRevocationError extends Schema.TaggedError<ServerAuthPairingLinkRevocationError>()(
  "ServerAuthPairingLinkRevocationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to revoke pairing link.";
  }
}

export class ServerAuthSessionTokenIssueError extends Schema.TaggedError<ServerAuthSessionTokenIssueError>()(
  "ServerAuthSessionTokenIssueError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to issue session token.";
  }
}

export class ServerAuthSessionsListError extends Schema.TaggedError<ServerAuthSessionsListError>()(
  "ServerAuthSessionsListError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to list sessions.";
  }
}

export class ServerAuthSessionRevocationError extends Schema.TaggedError<ServerAuthSessionRevocationError>()(
  "ServerAuthSessionRevocationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to revoke session.";
  }
}

export class ServerAuthOtherSessionsRevocationError extends Schema.TaggedError<ServerAuthOtherSessionsRevocationError>()(
  "ServerAuthOtherSessionsRevocationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to revoke other sessions.";
  }
}

export class ServerAuthWebSocketTokenIssueError extends Schema.TaggedError<ServerAuthWebSocketTokenIssueError>()(
  "ServerAuthWebSocketTokenIssueError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to issue websocket token.";
  }
}

export class ServerAuthDpopReplayStateRecordError extends Schema.TaggedError<ServerAuthDpopReplayStateRecordError>()(
  "ServerAuthDpopReplayStateRecordError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to record DPoP proof replay state.";
  }
}

export class ServerAuthDpopReplayKeyCalculationError extends Schema.TaggedError<ServerAuthDpopReplayKeyCalculationError>()(
  "ServerAuthDpopReplayKeyCalculationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to calculate DPoP replay key.";
  }
}

export class ServerAuthLinkedCloudAccountVerificationError extends Schema.TaggedError<ServerAuthLinkedCloudAccountVerificationError>()(
  "ServerAuthLinkedCloudAccountVerificationError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Could not verify the linked cloud account.";
  }
}

export class ServerAuthLinkedCloudAccountReadError extends Schema.TaggedError<ServerAuthLinkedCloudAccountReadError>()(
  "ServerAuthLinkedCloudAccountReadError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Could not read the linked cloud account.";
  }
}

export class ServerAuthLinkedCloudAccountMissingError extends Schema.TaggedError<ServerAuthLinkedCloudAccountMissingError>()(
  "ServerAuthLinkedCloudAccountMissingError",
  {},
) {
  override get message(): string {
    return "Cloud linked user is not installed for this environment.";
  }
}

export class ServerAuthCloudLinkJwtSigningError extends Schema.TaggedError<ServerAuthCloudLinkJwtSigningError>()(
  "ServerAuthCloudLinkJwtSigningError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to sign cloud link JWT.";
  }
}

export class ServerAuthCloudMintPublicKeyMissingError extends Schema.TaggedError<ServerAuthCloudMintPublicKeyMissingError>()(
  "ServerAuthCloudMintPublicKeyMissingError",
  {},
) {
  override get message(): string {
    return "Cloud mint public key is not installed for this environment.";
  }
}

export class ServerAuthCloudRelayIssuerMissingError extends Schema.TaggedError<ServerAuthCloudRelayIssuerMissingError>()(
  "ServerAuthCloudRelayIssuerMissingError",
  {},
) {
  override get message(): string {
    return "Cloud relay issuer is not installed for this environment.";
  }
}

export class ServerAuthCloudHealthJwtSigningError extends Schema.TaggedError<ServerAuthCloudHealthJwtSigningError>()(
  "ServerAuthCloudHealthJwtSigningError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to sign cloud health JWT.";
  }
}

export class ServerAuthCloudMintJwtSigningError extends Schema.TaggedError<ServerAuthCloudMintJwtSigningError>()(
  "ServerAuthCloudMintJwtSigningError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to sign cloud mint JWT.";
  }
}

export class ServerAuthConnectDevicesError extends Schema.TaggedError<ServerAuthConnectDevicesError>()(
  "ServerAuthConnectDevicesError",
  {
    ...serverAuthInternalErrorContext,
  },
) {
  override get message(): string {
    return "Failed to update Bottega Connect devices.";
  }
}

export const ServerAuthInternalError = Schema.Union([
  ServerAuthBootstrapCredentialValidationError,
  ServerAuthSessionCredentialValidationError,
  ServerAuthAuthenticatedSessionIssueError,
  ServerAuthAuthenticatedAccessTokenIssueError,
  ServerAuthPairingLinkCreationError,
  ServerAuthPairingLinksListError,
  ServerAuthPairingLinkRevocationError,
  ServerAuthSessionTokenIssueError,
  ServerAuthSessionsListError,
  ServerAuthSessionRevocationError,
  ServerAuthOtherSessionsRevocationError,
  ServerAuthWebSocketTokenIssueError,
  ServerAuthDpopReplayStateRecordError,
  ServerAuthDpopReplayKeyCalculationError,
  ServerAuthLinkedCloudAccountVerificationError,
  ServerAuthLinkedCloudAccountReadError,
  ServerAuthLinkedCloudAccountMissingError,
  ServerAuthCloudLinkJwtSigningError,
  ServerAuthCloudMintPublicKeyMissingError,
  ServerAuthCloudRelayIssuerMissingError,
  ServerAuthCloudHealthJwtSigningError,
  ServerAuthCloudMintJwtSigningError,
  ServerAuthConnectDevicesError,
  // bottega: A temporary pause is not a credential refusal.
  ConnectCheckPending,
]);
export type ServerAuthInternalError = typeof ServerAuthInternalError.Type;
export const isServerAuthInternalError = Schema.is(ServerAuthInternalError);

export class ServerAuthMissingCredentialError extends Schema.TaggedError<ServerAuthMissingCredentialError>()(
  "ServerAuthMissingCredentialError",
  {},
) {
  override get message(): string {
    return "Server authentication credential is missing.";
  }
}

export class ServerAuthInvalidCredentialError extends Schema.TaggedError<ServerAuthInvalidCredentialError>()(
  "ServerAuthInvalidCredentialError",
  {
    diagnostic: Schema.optional(Schema.String),
    credentialFailureReason: Schema.optionalKey(EnvironmentAuthCredentialFailureReason),
    dpopFailureReason: Schema.optionalKey(DpopFailureReason),
    // bottega: Distinguish host-enforced Connect sign-outs and disconnects from generic credential errors.
    connectRefusalReason: Schema.optionalKey(ConnectPeerRefusalReason),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return "Server authentication credential is invalid.";
  }
}

export const ServerAuthCredentialError = Schema.Union([
  ServerAuthMissingCredentialError,
  ServerAuthInvalidCredentialError,
]);
export type ServerAuthCredentialError = typeof ServerAuthCredentialError.Type;
export const isServerAuthCredentialError = Schema.is(ServerAuthCredentialError);
export const serverAuthCredentialReason = (
  error: ServerAuthCredentialError,
): "missing_credential" | "invalid_credential" =>
  error._tag === "ServerAuthMissingCredentialError" ? "missing_credential" : "invalid_credential";

export const serverAuthCredentialFailureReason = (
  error: ServerAuthCredentialError,
): EnvironmentAuthCredentialFailureReasonType | undefined =>
  error._tag === "ServerAuthInvalidCredentialError" ? error.credentialFailureReason : undefined;

export const serverAuthDpopFailureReason = (
  error: ServerAuthCredentialError,
): DpopFailureReasonType | undefined =>
  error._tag === "ServerAuthInvalidCredentialError" ? error.dpopFailureReason : undefined;

// bottega: Read the structured Connect refusal reason when a host rejected a signed-out or disconnected peer.
export const serverAuthConnectRefusalReason = (
  error: ServerAuthCredentialError,
): ConnectPeerRefusalReasonType | undefined =>
  error._tag === "ServerAuthInvalidCredentialError" ? error.connectRefusalReason : undefined;

export class ServerAuthInvalidScopeError extends Schema.TaggedError<ServerAuthInvalidScopeError>()(
  "ServerAuthInvalidScopeError",
  {},
) {
  override get message(): string {
    return "The requested authentication scope is invalid.";
  }
}

export class ServerAuthScopeNotGrantedError extends Schema.TaggedError<ServerAuthScopeNotGrantedError>()(
  "ServerAuthScopeNotGrantedError",
  {},
) {
  override get message(): string {
    return "The requested authentication scope was not granted.";
  }
}

export const ServerAuthInvalidRequestError = Schema.Union([
  ServerAuthInvalidScopeError,
  ServerAuthScopeNotGrantedError,
]);
export type ServerAuthInvalidRequestError = typeof ServerAuthInvalidRequestError.Type;
export const isServerAuthInvalidRequestError = Schema.is(ServerAuthInvalidRequestError);
export const serverAuthInvalidRequestReason = (
  error: ServerAuthInvalidRequestError,
): "invalid_scope" | "scope_not_granted" =>
  error._tag === "ServerAuthInvalidScopeError" ? "invalid_scope" : "scope_not_granted";

/** The credential is fine, but the host has not approved this T3 Connect device yet. */
export class ServerAuthConnectApprovalPendingError extends Schema.TaggedError<ServerAuthConnectApprovalPendingError>()(
  "ServerAuthConnectApprovalPendingError",
  {},
) {
  override get message(): string {
    return "This Bottega Connect device is waiting for approval.";
  }
}

export class ServerAuthMcpApprovalCodeError extends Schema.TaggedError<ServerAuthMcpApprovalCodeError>()(
  "ServerAuthMcpApprovalCodeError",
  { reason: Schema.Literals(["unknown_or_used", "not_a_pairing_code", "insufficient_scope"]) },
) {
  override get message(): string {
    return this.reason === "insufficient_scope"
      ? "That pairing code cannot grant this access. It has not been used, so choose an access level it grants, or create a code with the standard scopes."
      : this.reason === "not_a_pairing_code"
        ? "That is not a one-time pairing code."
        : "That pairing code is unknown, expired, or already used.";
  }
}

export class ServerAuthForbiddenOperationError extends Schema.TaggedError<ServerAuthForbiddenOperationError>()(
  "ServerAuthForbiddenOperationError",
  {},
) {
  override get message(): string {
    return "The current authentication session cannot revoke itself.";
  }
}

export class EnvironmentAuth extends Context.Service<
  EnvironmentAuth,
  {
    readonly getDescriptor: () => Effect.Effect<ServerAuthDescriptor>;
    readonly getSessionState: (
      request: HttpServerRequest.HttpServerRequest,
    ) => Effect.Effect<AuthSessionState, ServerAuthInternalError>;
    readonly createBrowserSession: (
      credential: string,
      requestMetadata: AuthClientMetadata,
      previousSessionToken?: string,
    ) => Effect.Effect<
      {
        readonly response: AuthBrowserSessionResult;
        readonly sessionToken: string;
        readonly cookieName?: string;
        readonly expireNormalCookie?: boolean;
      },
      ServerAuthInvalidCredentialError | ServerAuthInternalError
    >;
    readonly exchangeBootstrapCredentialForAccessToken: (
      credential: string,
      requestedScopes: ReadonlyArray<AuthEnvironmentScope> | undefined,
      requestMetadata: AuthClientMetadata,
      input?: {
        readonly proofKeyThumbprint?: string;
        // bottega: Captured during verified token exchange.
        readonly clientSurface?: AuthClientMetadata["surface"];
        // bottega: Post-grant Connect peer access and superseded sign-out cleanup policy.
        readonly connectPeerPolicy?: ConnectPeerExchangePolicy;
        readonly consumeProof?: Effect.Effect<
          void,
          ServerAuthInvalidCredentialError | ServerAuthInternalError
        >;
      },
    ) => Effect.Effect<
      AuthAccessTokenResult,
      | ServerAuthInvalidCredentialError
      | ServerAuthInvalidRequestError
      | ServerAuthConnectApprovalPendingError
      | ServerAuthInternalError
    >;
    readonly renewAccessToken: (
      accessToken: string,
      proofKeyThumbprint: string,
      consumeProof: Effect.Effect<void, ServerAuthInvalidCredentialError | ServerAuthInternalError>,
      // bottega: Enforce Connect peer policy on direct Connect token renewal.
      options?: {
        readonly connectPeerPolicy?: ConnectPeerExchangePolicy;
        // bottega: Upgrade an unclassified device session at renewal.
        readonly clientSurface?: AuthClientMetadata["surface"];
        readonly secureTransport?: boolean;
      },
    ) => Effect.Effect<
      AuthAccessTokenResult,
      ServerAuthInvalidCredentialError | ServerAuthInternalError
    >;
    readonly createPairingLink: (input?: {
      readonly callerSessionId?: AuthSessionId;
      readonly ttl?: Duration.Duration;
      readonly label?: string;
      readonly scopes?: ReadonlyArray<AuthEnvironmentScope>;
      readonly subject?: string;
      readonly proofKeyThumbprint?: string;
      readonly purpose?: "startup";
      readonly mcpApproval?: AuthMcpClientAccess;
      readonly requiresConnectApproval?: boolean;
    }) => Effect.Effect<
      IssuedPairingLink,
      | ServerAuthInvalidCredentialError
      | ServerAuthInternalError
      | ManagedLimits.ManagedPolicyRefusedError
    >;
    /**
     * The one-time credential T3 Connect hands a device. With approval required, an untrusted
     * device key gets one that waits for approval, and keeps it across retries.
     */
    readonly issueConnectCredential: (input: {
      // bottega: Only CloudLink supplies this verified relay identity.
      readonly relay?: { readonly userId: string; readonly signInId?: string };
      readonly proofKeyThumbprint: string;
      readonly requireApproval: boolean;
    }) => Effect.Effect<
      { readonly credential: string; readonly expiresAt: DateTime.Utc },
      ServerAuthInternalError | ManagedLimits.ManagedPolicyRefusedError
    >;
    // bottega: Sign-out is serialized with exchange and renewal.
    readonly signOutConnectDevice: SignOutConnectDevice;
    // bottega: Recheck the warning under the Connect trust lock before changing access.
    readonly disconnectDeviceNotice: DisconnectOnNotice;
    readonly connectChecks: Effect.Effect<ConnectHostChecks>;
    readonly approveConnectDevice: (
      pairingLinkId: string,
    ) => Effect.Effect<boolean, ServerAuthInternalError>;
    /** Pairing link ids of waiting devices that show this code; more than one is ambiguous. */
    readonly connectRequestsShowingCode: (
      verificationCode: string,
    ) => Effect.Effect<ReadonlyArray<string>, ServerAuthInternalError>;
    /** Trusted devices that show this code; more than one is ambiguous. */
    readonly connectDevicesShowingCode: (
      verificationCode: string,
    ) => Effect.Effect<ReadonlyArray<AuthConnectDevice>, ServerAuthInternalError>;
    readonly listConnectDevices: () => Effect.Effect<
      ReadonlyArray<AuthConnectDevice>,
      ServerAuthInternalError
    >;
    /** Stops trusting a device key and ends the sessions it holds. */
    readonly revokeConnectDevice: (
      proofKeyThumbprint: string,
      // bottega: Allow scoping revocation to cloud-connect sessions.
      options?: { readonly connectSessionsOnly?: boolean },
    ) => Effect.Effect<boolean, ServerAuthInternalError>;
    // bottega: Remote control off ends Connect sessions, unspent Connect links, and peer-link
    // sessions while keeping device trust, so approval survives remote control turning back on.
    readonly revokeConnectAccess: (options?: {
      readonly forgetTrust: boolean;
    }) => Effect.Effect<
      { readonly sessions: number; readonly pairingLinks: number },
      ServerAuthInternalError
    >;
    readonly issuePairingCredential: {
      (
        input?: AuthCreatePairingCredentialInput,
        /** Only a proof from this key redeems the code. */
        proofKeyThumbprint?: string,
      ): Effect.Effect<
        AuthPairingCredentialResult,
        ServerAuthInternalError | ManagedLimits.ManagedPolicyRefusedError
      >;
      (
        input: AuthCreatePairingCredentialInput | undefined,
        proofKeyThumbprint: string | undefined,
        /** Re-checked inside `connectTrustLock` so a revoked caller cannot leave a live link. */
        callerSessionId: AuthSessionId,
      ): Effect.Effect<
        AuthPairingCredentialResult,
        | ServerAuthInvalidCredentialError
        | ServerAuthInternalError
        | ManagedLimits.ManagedPolicyRefusedError
      >;
    };
    readonly issueStartupPairingCredential: () => Effect.Effect<
      AuthPairingCredentialResult,
      ServerAuthInternalError
    >;
    readonly listPairingLinks: (input?: {
      readonly excludeSubjects?: ReadonlyArray<string>;
    }) => Effect.Effect<ReadonlyArray<AuthPairingLink>, ServerAuthInternalError>;
    readonly revokePairingLink: (id: string) => Effect.Effect<boolean, ServerAuthInternalError>;
    readonly issueSession: (input?: {
      readonly ttl?: Duration.Duration;
      readonly subject?: string;
      readonly scopes?: ReadonlyArray<AuthEnvironmentScope>;
      readonly label?: string;
    }) => Effect.Effect<IssuedBearerSession, ServerAuthInternalError>;
    readonly listSessions: () => Effect.Effect<
      ReadonlyArray<AuthClientSession>,
      ServerAuthInternalError
    >;
    readonly revokeSession: (
      sessionId: AuthSessionId,
    ) => Effect.Effect<boolean, ServerAuthInternalError>;
    readonly listClientSessions: (
      currentSessionId: AuthSessionId,
    ) => Effect.Effect<ReadonlyArray<AuthClientSession>, ServerAuthInternalError>;
    /** Revokes a session; one bound to a device key takes the device's trust and sessions with it. */
    readonly revokeClient: (
      sessionId: AuthSessionId,
    ) => Effect.Effect<boolean, ServerAuthInternalError>;
    readonly revokeClientSession: (
      currentSessionId: AuthSessionId,
      targetSessionId: AuthSessionId,
    ) => Effect.Effect<boolean, ServerAuthForbiddenOperationError | ServerAuthInternalError>;
    readonly revokeOtherClientSessions: (
      currentSessionId: AuthSessionId,
    ) => Effect.Effect<number, ServerAuthInternalError>;
    readonly authenticateHttpRequest: (
      request: HttpServerRequest.HttpServerRequest,
    ) => Effect.Effect<AuthenticatedSession, ServerAuthCredentialError | ServerAuthInternalError>;
    readonly authenticateWebSocketUpgrade: (
      request: HttpServerRequest.HttpServerRequest,
      use: AuthWebSocketTicketUse,
    ) => Effect.Effect<AuthenticatedSession, ServerAuthCredentialError | ServerAuthInternalError>;
    readonly issueWebSocketTicket: (
      session: Pick<AuthenticatedSession, "sessionId" | "proofKeyThumbprint">,
      input?: { readonly use?: AuthWebSocketTicketUse },
    ) => Effect.Effect<AuthWebSocketTicketResult, ServerAuthInternalError>;
    readonly issueStartupPairingUrl: (
      baseUrl: string,
    ) => Effect.Effect<string, ServerAuthInternalError>;
    readonly authenticateMcpClient: (
      request: HttpServerRequest.HttpServerRequest,
      // bottega: A status check verifies the session without counting it as use.
      intent?: "check",
    ) => Effect.Effect<McpClientSession, ServerAuthCredentialError | ServerAuthInternalError>;
    /** Ends the MCP client session `token` belongs to. False when it is no live MCP client token. */
    readonly revokeMcpClientToken: (
      token: string,
    ) => Effect.Effect<boolean, ServerAuthInternalError>;
    /** How many times "revoke all others" has run since this server started. */
    readonly otherSessionRevocationCount: Effect.Effect<number>;
    readonly issueMcpClientSession: (input: {
      readonly label: string;
      readonly access: AuthMcpClientAccess;
      readonly peerLink: boolean;
      readonly client: AuthClientMetadata;
      /**
       * `otherSessionRevocationCount` read before the sign-in was approved. The session is
       * refused when "revoke all others" has run since.
       */
      readonly approvedAtRevocationCount?: number;
    }) => Effect.Effect<
      {
        readonly sessionId: AuthSessionId;
        readonly token: string;
        readonly expiresAt: DateTime.DateTime;
      },
      ServerAuthInvalidCredentialError | ServerAuthInternalError
    >;
    /**
     * Spends a code covering all granted scopes and returns the level it approves. A level-bound
     * code must name `access`. Rejects desktop grants and leaves refused codes unspent.
     */
    readonly consumeMcpApprovalCode: (
      code: string,
      access: AuthMcpClientAccess,
      peerLink?: boolean,
    ) => Effect.Effect<
      AuthMcpClientAccess,
      ServerAuthMcpApprovalCodeError | ServerAuthInternalError
    >;
  }
>()("bottega/auth/EnvironmentAuth") {}

type BootstrapExchangeResult = {
  readonly response: AuthBrowserSessionResult;
  readonly sessionToken: string;
  readonly cookieName?: string;
  readonly expireNormalCookie?: boolean;
};

const AUTHORIZATION_PREFIX = "Bearer ";
const DPOP_AUTHORIZATION_PREFIX = "DPoP ";
const WebSocketUpgradeQuery = Schema.Struct({
  wsTicket: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
  dpop: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
});
const decodeWebSocketUpgradeQuery = Schema.decodeEffect(WebSocketUpgradeQuery);

const bySessionPriority = (left: AuthClientSession, right: AuthClientSession) => {
  const leftCanManage = left.scopes.includes(AuthAccessWriteScope);
  const rightCanManage = right.scopes.includes(AuthAccessWriteScope);
  if (leftCanManage !== rightCanManage) {
    return leftCanManage ? -1 : 1;
  }
  if (left.connected !== right.connected) {
    return left.connected ? -1 : 1;
  }
  return right.issuedAt.epochMilliseconds - left.issuedAt.epochMilliseconds;
};

function toBootstrapExchangeError(
  cause: PairingGrantStore.BootstrapCredentialError,
): ServerAuthInvalidCredentialError | ServerAuthInternalError {
  if (PairingGrantStore.isBootstrapCredentialInternalError(cause)) {
    return new ServerAuthBootstrapCredentialValidationError({ cause });
  }

  return new ServerAuthInvalidCredentialError({
    cause,
  });
}

const rejectMcpClientAudience = <S extends { readonly subject: string }>(session: S) =>
  session.subject === MCP_CLIENT_SUBJECT
    ? Effect.fail(
        new ServerAuthInvalidCredentialError({
          diagnostic: "MCP client sessions are only accepted by the MCP endpoint.",
        }),
      ).pipe(Effect.tap(() => Effect.logWarning("Rejected an MCP client session outside /mcp.")))
    : Effect.succeed(session);

const sessionCredentialFailureReason = (
  cause: SessionStore.SessionCredentialInvalidError,
): EnvironmentAuthCredentialFailureReasonType | undefined => {
  switch (cause._tag) {
    case "SessionTokenExpiredError":
    case "WebSocketSessionExpiredError":
      return "session_expired";
    case "SessionTokenRevokedError":
    case "WebSocketSessionRevokedError":
      return "session_revoked";
    default:
      return undefined;
  }
};

const toSessionVerificationError = (cause: SessionStore.SessionCredentialError) => {
  if (!SessionStore.isSessionCredentialInvalidError(cause)) {
    return new ServerAuthSessionCredentialValidationError({ cause });
  }
  const credentialFailureReason = sessionCredentialFailureReason(cause);
  return new ServerAuthInvalidCredentialError({
    ...(credentialFailureReason === undefined ? {} : { credentialFailureReason }),
    cause,
  });
};

const mapSessionVerificationErrors = <A, R>(
  effect: Effect.Effect<A, SessionStore.SessionCredentialError, R>,
): Effect.Effect<A, ServerAuthInvalidCredentialError | ServerAuthInternalError, R> =>
  effect.pipe(Effect.mapError(toSessionVerificationError));

export function parseBearerToken(request: HttpServerRequest.HttpServerRequest): string | null {
  const header = request.headers["authorization"];
  if (typeof header !== "string" || !/^Bearer /i.test(header)) {
    return null;
  }
  const token = header.slice(AUTHORIZATION_PREFIX.length).trim();
  return token.length > 0 ? token : null;
}

function parseDpopToken(request: HttpServerRequest.HttpServerRequest): string | null {
  const header = request.headers["authorization"];
  if (typeof header !== "string" || !/^DPoP /i.test(header)) {
    return null;
  }
  const token = header.slice(DPOP_AUTHORIZATION_PREFIX.length).trim();
  return token.length > 0 ? token : null;
}

export function selectRequestCredential(
  request: HttpServerRequest.HttpServerRequest,
  cookieName: string,
  legacyCookieName: string | undefined,
) {
  const cookieToken = request.cookies[cookieName];
  if (cookieToken) {
    return { token: cookieToken, source: "cookie" } as const;
  }

  const bearerToken = parseBearerToken(request);
  if (bearerToken !== null) {
    return { token: bearerToken, source: "bearer" } as const;
  }

  const dpopToken = parseDpopToken(request);
  if (dpopToken !== null) {
    return { token: dpopToken, source: "dpop" } as const;
  }

  const legacyToken = legacyCookieName ? request.cookies[legacyCookieName] : undefined;
  if (legacyToken !== undefined) {
    return { token: legacyToken, source: "legacy-cookie" } as const;
  }

  return undefined;
}

type RequestCredentialSource = NonNullable<ReturnType<typeof selectRequestCredential>>["source"];

export const isBrowserCookieCredential = (source: RequestCredentialSource | "dev-cookie") =>
  source === "cookie" || source === "legacy-cookie" || source === "dev-cookie";

function firstHeaderValue(value: string | undefined): string | undefined {
  const first = value?.split(",")[0]?.trim().toLowerCase();
  return first && first.length > 0 ? first : undefined;
}

// Missing Origin allows same-origin reads and non-browser clients; otherwise require
// same-origin Sec-Fetch-Site, this server's host (including X-Forwarded-Host), or a trusted app origin.
function isBrowserOriginAllowed(
  request: HttpServerRequest.HttpServerRequest,
  trustedOrigins: ReadonlySet<string>,
): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  if (request.headers["sec-fetch-site"] === "same-origin") return true;
  if (trustedOrigins.has(origin)) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  if (originHost === "") return false;
  return (
    originHost === firstHeaderValue(request.headers.host) ||
    originHost === firstHeaderValue(request.headers["x-forwarded-host"])
  );
}

/** @public */
export const make = Effect.gen(function* () {
  const policy = yield* EnvironmentAuthPolicy.EnvironmentAuthPolicy;
  const bootstrapCredentials = yield* PairingGrantStore.PairingGrantStore;
  const sessions = yield* SessionStore.SessionStore;
  const secretStore = yield* ServerSecretStore.ServerSecretStore;
  const digest = yield* Digest.Digest;
  const descriptor = yield* policy.getDescriptor();
  const config = yield* ServerConfig.ServerConfig;
  const managedPolicy = yield* ManagedPolicy.ManagedPolicy;
  const devAuth = resolveReusableDevAuth(config);

  const authenticateToken = (
    token: string,
  ): Effect.Effect<
    AuthenticatedSession,
    ServerAuthInvalidCredentialError | ServerAuthInternalError
  > =>
    sessions.verify(token).pipe(
      Effect.tapError((cause) =>
        SessionStore.isSessionCredentialInvalidError(cause)
          ? Effect.logWarning("Rejected authenticated session credential.").pipe(
              Effect.annotateLogs({
                reason: cause.message,
              }),
            )
          : Effect.void,
      ),
      mapSessionVerificationErrors,
      Effect.flatMap(rejectMcpClientAudience),
      Effect.map((session) => ({
        sessionId: session.sessionId,
        subject: session.subject,
        method: session.method,
        // bottega: Only the authenticated session supplies App availability.
        clientSurface: session.client.surface,
        scopes: session.scopes,
        ...(session.proofKeyThumbprint ? { proofKeyThumbprint: session.proofKeyThumbprint } : {}),
        ...(session.expiresAt ? { expiresAt: session.expiresAt } : {}),
      })),
    );

  const resolveRequestCredential = (request: HttpServerRequest.HttpServerRequest) => {
    const selectedCredential = selectRequestCredential(
      request,
      sessions.cookieName,
      sessions.legacyCookieName,
    );
    const hasAuthorization = request.headers.authorization !== undefined;
    const devCookieToken = devAuth ? request.cookies[devAuth.cookieName] : undefined;
    return (
      selectedCredential ??
      (!hasAuthorization && devCookieToken !== undefined
        ? { token: devCookieToken, source: "dev-cookie" as const }
        : undefined)
    );
  };

  // Cookies span ports; reject cookie-authenticated requests and sockets from other same-site origins.
  const trustedBrowserOrigins = new Set<string>([
    ...(config.devUrl ? [config.devUrl.origin] : []),
    ...DESKTOP_RENDERER_ORIGINS,
    ...config.devAllowedOrigins,
  ]);

  const authenticateRequest = (
    request: HttpServerRequest.HttpServerRequest,
  ): Effect.Effect<AuthenticatedSession, ServerAuthCredentialError | ServerAuthInternalError> => {
    const dpopToken = parseDpopToken(request);
    const credential = resolveRequestCredential(request);
    if (!credential?.token) {
      return Effect.fail(new ServerAuthMissingCredentialError({}));
    }
    if (
      isBrowserCookieCredential(credential.source) &&
      !isBrowserOriginAllowed(request, trustedBrowserOrigins)
    ) {
      return Effect.fail(
        new ServerAuthInvalidCredentialError({
          diagnostic: "Browser sessions are only accepted from the app's own origin.",
        }),
      );
    }
    return authenticateToken(credential.token).pipe(
      Effect.flatMap((session) => {
        if (session.proofKeyThumbprint) {
          if (!dpopToken || dpopToken !== credential.token) {
            return Effect.fail(
              new ServerAuthInvalidCredentialError({
                diagnostic: "DPoP-bound access token requires DPoP authorization.",
                dpopFailureReason: "invalid_proof",
              }),
            );
          }
          return verifyRequestDpopProof({
            request,
            expectedThumbprint: session.proofKeyThumbprint,
            expectedAccessToken: dpopToken,
          }).pipe(
            Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
            Effect.provideService(Digest.Digest, digest),
            Effect.as(session),
          );
        }
        if (dpopToken) {
          return Effect.fail(
            new ServerAuthInvalidCredentialError({
              diagnostic: "DPoP authorization requires a proof-bound access token.",
              dpopFailureReason: "invalid_proof",
            }),
          );
        }
        return Effect.succeed(session);
      }),
    );
  };

  const getSessionState: EnvironmentAuth["Service"]["getSessionState"] = (request) =>
    authenticateRequest(request).pipe(
      Effect.map(
        (session) =>
          ({
            authenticated: true,
            auth: descriptor,
            ...authScopeResponse(session.scopes),
            sessionMethod: session.method,
            sessionId: session.sessionId,
            ...(session.expiresAt ? { expiresAt: DateTime.toUtc(session.expiresAt) } : {}),
          }) satisfies AuthSessionState,
      ),
      Effect.catchIf(isServerAuthCredentialError, () =>
        Effect.succeed({
          authenticated: false,
          auth: descriptor,
        } satisfies AuthSessionState),
      ),
      Effect.withSpan("EnvironmentAuth.getSessionState"),
    );

  // Bottega Connect credential issuance, DPoP exchanges and device revocation take turns. Two mints
  // at once would open two requests with one code, and a revoke landing between an exchange
  // spending its credential and trusting the key would be undone by that exchange.
  const connectTrustLock = yield* Semaphore.make(1);
  // bottega: Pairing ids bind verified relay identities without persisting raw credentials.
  const connectStore = yield* sessions.connectStore;
  const mints = makeConnectMintGuard(
    connectStore,
    yield* sessions.connectChecks,
    secretStore,
    digest,
  );

  // Counts "revoke all others" runs. An exchange or sign-in approval that began before a run
  // issues its session here, under the lock the run holds, so it cannot leave a session behind.
  const otherSessionRevocations = yield* Ref.make(0);
  const issueUnlessOthersRevokedSince = <A, E>(since: number, issue: Effect.Effect<A, E>) =>
    Ref.get(otherSessionRevocations).pipe(
      Effect.flatMap((count): Effect.Effect<A, E | ServerAuthInvalidCredentialError> =>
        count === since
          ? issue
          : Effect.fail(
              new ServerAuthInvalidCredentialError({
                diagnostic: "All other sessions were revoked before this one was issued.",
                credentialFailureReason: "session_revoked",
              }),
            ),
      ),
      connectTrustLock.withPermits(1),
    );

  const createBrowserSession: EnvironmentAuth["Service"]["createBrowserSession"] = Effect.fn(
    "EnvironmentAuth.createBrowserSession",
  )(function* (credential, requestMetadata, previousSessionToken) {
    if (devAuth?.matches(credential)) {
      return yield* sessions.verify(credential).pipe(
        mapSessionVerificationErrors,
        Effect.zipWith(
          DateTime.now,
          (session, now) =>
            ({
              response: {
                authenticated: true,
                ...authScopeResponse(session.scopes),
                sessionMethod: session.method,
                expiresAt: DateTime.toUtc(DateTime.add(now, { days: 30 })),
              } satisfies AuthBrowserSessionResult,
              sessionToken: credential,
              cookieName: devAuth.cookieName,
              expireNormalCookie: true,
            }) satisfies BootstrapExchangeResult,
        ),
        Effect.withSpan("EnvironmentAuth.createBrowserSession"),
      );
    }
    const revocationsAtStart = yield* Ref.get(otherSessionRevocations);
    const previousSession =
      previousSessionToken === undefined
        ? undefined
        : yield* sessions.verify(previousSessionToken).pipe(
            Effect.catchIf(SessionStore.isSessionCredentialInvalidError, () => Effect.void),
            Effect.mapError((cause) => new ServerAuthSessionCredentialValidationError({ cause })),
          );
    const grant = yield* bootstrapCredentials
      .consume(credential)
      .pipe(Effect.mapError(toBootstrapExchangeError));
    const session = yield* issueUnlessOthersRevokedSince(
      revocationsAtStart,
      sessions
        .issue({
          method: "browser-session-cookie",
          subject: grant.subject,
          scopes: grant.scopes,
          ...(previousSession?.method === "browser-session-cookie"
            ? { replaceSessionId: previousSession.sessionId }
            : {}),
          client: {
            ...requestMetadata,
            // bottega: A browser cookie always belongs to Web.
            surface: "web",
            ...(grant.label ? { label: grant.label } : {}),
          },
        })
        .pipe(Effect.mapError((cause) => new ServerAuthAuthenticatedSessionIssueError({ cause }))),
    );
    return {
      response: {
        authenticated: true,
        ...authScopeResponse(session.scopes),
        sessionMethod: session.method,
        expiresAt: DateTime.toUtc(session.expiresAt),
      } satisfies AuthBrowserSessionResult,
      sessionToken: session.token,
    } satisfies BootstrapExchangeResult;
  });

  type ResolvedBootstrapGrant = Pick<
    PairingGrantStore.BootstrapGrant,
    // bottega: Keep the consumed mint identity until the Connect login is verified.
    "scopes" | "subject" | "label" | "pairingLinkId"
  > & {
    readonly method: PairingGrantStore.BootstrapGrant["method"] | "reusable-dev-token";
  };
  const resolveBootstrapGrant = (
    credential: string,
    input?: {
      readonly proofKeyThumbprint?: string;
      readonly requestedScopes?: ReadonlyArray<AuthEnvironmentScope>;
      readonly requiredScopes?: ReadonlyArray<AuthEnvironmentScope>;
      readonly allowedSubject?: string;
      /** Shown to approvers when the credential waits on T3 Connect device approval. */
      readonly requestMetadata?: AuthClientMetadata;
      // bottega: Evaluate Connect peer access only after the grant is verified as Connect.
      readonly connectPeerPolicy?: ConnectPeerExchangePolicy;
    },
  ): Effect.Effect<
    ResolvedBootstrapGrant,
    | ServerAuthInvalidCredentialError
    | ServerAuthInternalError
    | ServerAuthScopeNotGrantedError
    | ServerAuthConnectApprovalPendingError
  > => {
    if (!devAuth?.matches(credential)) {
      return bootstrapCredentials.consume(credential, input).pipe(
        Effect.catchTags({
          BootstrapCredentialConnectApprovalPendingError: Effect.fnUntraced(function* (pending) {
            // bottega: Refuse blocked Connect peers and drop the pending approval row instead of surfacing a prompt.
            const login = yield* mints.exchange(
              pending.pairingLinkId,
              input?.proofKeyThumbprint,
              input?.requestMetadata ?? { deviceType: "unknown" },
            );
            const decision = input?.connectPeerPolicy
              ? yield* input.connectPeerPolicy.evaluate(login.client.signInId)
              : { refused: false as const };
            if (decision.refused) {
              yield* bootstrapCredentials
                .revoke(pending.pairingLinkId)
                .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
              return yield* new ServerAuthInvalidCredentialError(
                decision.refusalReason !== undefined
                  ? { connectRefusalReason: decision.refusalReason }
                  : {},
              );
            }
            yield* recordConnectRequest(pending.pairingLinkId, login.client);
            return yield* new ServerAuthConnectApprovalPendingError({});
          }),
        }),
        Effect.mapError((cause) =>
          cause._tag === "BootstrapCredentialScopeNotGrantedError"
            ? new ServerAuthScopeNotGrantedError({})
            : cause._tag === "ServerAuthConnectApprovalPendingError" ||
                isServerAuthInternalError(cause) ||
                cause._tag === "ServerAuthInvalidCredentialError"
              ? cause
              : toBootstrapExchangeError(cause),
        ),
      );
    }
    return sessions.verify(credential).pipe(
      mapSessionVerificationErrors,
      Effect.filterOrFail(
        (session) =>
          input?.requiredScopes === undefined ||
          input.requiredScopes.every((scope) => session.scopes.includes(scope)),
        () => new ServerAuthScopeNotGrantedError({}),
      ),
      Effect.map(
        (session) =>
          ({
            method: "reusable-dev-token",
            scopes: session.scopes,
            subject: "reusable-dev-token-child",
          }) satisfies ResolvedBootstrapGrant,
      ),
    );
  };

  const toAccessTokenResult = (session: SessionStore.IssuedSession) =>
    DateTime.now.pipe(
      Effect.map(
        (now) =>
          ({
            // bottega: Expose only the check that actually limited this signed token.
            ...session.check,
            access_token: session.token,
            issued_token_type: AuthAccessTokenType,
            token_type: session.proofKeyThumbprint ? "DPoP" : "Bearer",
            expires_in: Math.max(
              0,
              Math.floor((session.expiresAt.epochMilliseconds - now.epochMilliseconds) / 1000),
            ),
            scope: encodeOAuthScope(session.scopes),
          }) satisfies AuthAccessTokenResult,
      ),
      // bottega: The host must be able to grant at least one whole second.
      Effect.filterOrFail(
        (result) => !session.check || result.expires_in > 0,
        () => new ConnectCheckPending({}),
      ),
    );

  const renewAccessToken: EnvironmentAuth["Service"]["renewAccessToken"] = Effect.fn(
    "EnvironmentAuth.renewAccessToken",
  )(function* (accessToken, proofKeyThumbprint, consumeProof, options) {
    // bottega: Serialize Connect renewal under connectTrustLock so concurrent revocation cannot race it.
    return yield* connectTrustLock.withPermits(1)(
      sessions
        .renew(accessToken, {
          proofKeyThumbprint,
          ttl: RENEWABLE_ACCESS_TOKEN_TTL,
          // bottega: The existing renew transaction also binds a missing surface.
          clientSurface: options?.clientSurface,
          renewalWindow: RENEWABLE_SESSION_WINDOW,
          consumeProof,
          // bottega: Reject a denied login even when the device has since logged in again.
          checkConnectLogin: (login) => mints.checkLogin(proofKeyThumbprint, login),
          authorizeRenewal: ({ subject, linkBinding, signInId }) =>
            authorizeConnectTokenRenewal({
              subject,
              linkBinding,
              // bottega: Presentation metadata cannot replace the authenticated login.
              secureTransport: options?.secureTransport,
              signInId,
              secretStore,
              digest,
              connectPeerPolicy: options?.connectPeerPolicy,
            }),
        })
        .pipe(
          Effect.mapError((cause) =>
            isServerAuthCredentialError(cause) || isServerAuthInternalError(cause)
              ? cause
              : toSessionVerificationError(cause),
          ),
          Effect.flatMap(toAccessTokenResult),
        ),
    );
  });

  const exchangeBootstrapCredentialForAccessToken: EnvironmentAuth["Service"]["exchangeBootstrapCredentialForAccessToken"] =
    (credential, requestedScopes, requestMetadata, input) => {
      const exchangeSince = (revocationsAtStart: number) =>
        resolveBootstrapGrant(credential, {
          ...input,
          requestMetadata,
          ...(requestedScopes !== undefined ? { requestedScopes } : {}),
        }).pipe(
          // bottega: The signed mint owns the login, not mutable client presentation metadata.
          Effect.flatMap((grant) =>
            Effect.gen(function* () {
              const login =
                grant.subject === CLOUD_CONNECT_SUBJECT
                  ? yield* mints.exchange(
                      grant.pairingLinkId,
                      input?.proofKeyThumbprint,
                      requestMetadata,
                    )
                  : { client: requestMetadata, identity: undefined };
              return { ...grant, login };
            }),
          ),
          // bottega: Enforce Connect sign-out/disconnect rules only after verifying the grant belongs to Connect.
          Effect.tap((grant) =>
            grant.subject === CLOUD_CONNECT_SUBJECT && input?.connectPeerPolicy !== undefined
              ? input.connectPeerPolicy
                  .evaluate(grant.login.client.signInId)
                  .pipe(
                    Effect.flatMap((decision) =>
                      decision.refused
                        ? Effect.fail(
                            new ServerAuthInvalidCredentialError(
                              decision.refusalReason !== undefined
                                ? { connectRefusalReason: decision.refusalReason }
                                : {},
                            ),
                          )
                        : Effect.void,
                    ),
                  )
              : Effect.void,
          ),
          // bottega: A computer whose remote control is off issues no session, whoever presents
          // the credential (logic in bottega/remoteControl.ts).
          Effect.tap(refuseConnectExchangeWhileOff(secretStore)),
          // Every Bottega Connect key that gets in is remembered, so turning approval on later
          // keeps the devices already in use and lists them for review.
          Effect.tap((grant) =>
            grant.subject === CLOUD_CONNECT_SUBJECT && input?.proofKeyThumbprint
              ? bootstrapCredentials
                  .trustConnectDevice(
                    input.proofKeyThumbprint,
                    grant.login.client,
                    grant.login.identity,
                  )
                  .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })))
              : Effect.void,
          ),
          Effect.flatMap((grant) =>
            Effect.gen(function* () {
              const grantedScopes =
                requestedScopes === undefined
                  ? grant.scopes
                  : [...new Set(requestedScopes)].filter((scope) => grant.scopes.includes(scope));
              if (grantedScopes.length === 0) {
                return yield* new ServerAuthScopeNotGrantedError({});
              }
              // bottega: Allow Connect DPoP sessions to renew directly while bound to the active Connect link.
              const connectLinkBinding =
                grant.subject === CLOUD_CONNECT_SUBJECT
                  ? yield* resolveConnectLinkBinding(secretStore, digest)
                  : Option.none<string>();
              const renewable = isRenewableDpopGrant(
                grant,
                input?.proofKeyThumbprint,
                PAIRING_LINK_SUBJECT,
                connectLinkBinding,
              );
              if (renewable && input?.consumeProof !== undefined) {
                yield* input.consumeProof;
              }
              const issue = sessions
                .issue({
                  method: input?.proofKeyThumbprint ? "dpop-access-token" : "bearer-access-token",
                  subject: grant.subject,
                  // bottega: Keep client-supplied login labels out of the verified session column.
                  ...(grant.login.identity
                    ? { verifiedConnectLogin: grant.login.identity.signInId }
                    : {}),
                  scopes: grantedScopes,
                  ...(input?.proofKeyThumbprint
                    ? {
                        proofKeyThumbprint: input.proofKeyThumbprint,
                        // bottega: Connect DPoP sessions are renewable too, so apply Connect's per-device TTL before RENEWABLE_ACCESS_TOKEN_TTL.
                        ttl:
                          grant.subject === CLOUD_CONNECT_SUBJECT
                            ? connectSessionTtl(input.proofKeyThumbprint)
                            : renewable
                              ? RENEWABLE_ACCESS_TOKEN_TTL
                              : Duration.hours(1),
                      }
                    : {}),
                  ...(renewable ? { renewalWindow: RENEWABLE_SESSION_WINDOW } : {}),
                  ...(renewable &&
                  grant.subject === CLOUD_CONNECT_SUBJECT &&
                  Option.isSome(connectLinkBinding)
                    ? {
                        linkBinding: connectLinkBinding.value,
                        enforceAccessExpiryOnSocket: true,
                      }
                    : {}),
                  replaceActiveForSubjectAndMethod: grant.method === "desktop-bootstrap",
                  client: {
                    // bottega: Keep the verified login on each Connect session.
                    ...grant.login.client,
                    // bottega: Local desktop grants are host-issued. Only a paired device
                    // with a verified proof key may declare its surface remotely.
                    ...(grant.method === "desktop-bootstrap"
                      ? { surface: "desktop" as const }
                      : input?.proofKeyThumbprint &&
                          input.clientSurface &&
                          (grant.subject === CLOUD_CONNECT_SUBJECT ||
                            grant.subject === PAIRING_LINK_SUBJECT)
                        ? { surface: input.clientSurface }
                        : {}),
                    // A pairing link's label may be a name someone chose. Bottega Connect's is fixed.
                    ...(grant.label &&
                    !(grant.subject === CLOUD_CONNECT_SUBJECT && grant.login.client.label)
                      ? { label: grant.label }
                      : {}),
                  },
                })
                .pipe(
                  Effect.mapError((cause) =>
                    cause._tag === "ConnectCheckPending"
                      ? cause
                      : new ServerAuthAuthenticatedAccessTokenIssueError({ cause }),
                  ),
                );
              // A proof-key exchange holds the lock from before it spends its credential.
              const issued = yield* input?.proofKeyThumbprint
                ? issue
                : issueUnlessOthersRevokedSince(revocationsAtStart, issue);
              // bottega: Clear the exact superseded Connect sign-out rule only after a Connect session is issued.
              if (
                grant.subject === CLOUD_CONNECT_SUBJECT &&
                input?.connectPeerPolicy !== undefined
              ) {
                yield* input.connectPeerPolicy.clearSuperseded();
              }
              return issued;
            }),
          ),
          Effect.flatMap(toAccessTokenResult),
          (exchange) =>
            input?.proofKeyThumbprint ? connectTrustLock.withPermits(1)(exchange) : exchange,
        );
      return Ref.get(otherSessionRevocations).pipe(
        Effect.flatMap(exchangeSince),
        Effect.withSpan("EnvironmentAuth.exchangeBootstrapCredentialForAccessToken"),
      );
    };

  const toPairingCredential = (issued: IssuedPairingLink): AuthPairingCredentialResult => ({
    id: issued.id,
    credential: issued.credential,
    ...(issued.label ? { label: issued.label } : {}),
    expiresAt: issued.expiresAt,
  });

  const issuePairingLink = Effect.fn("EnvironmentAuth.issuePairingLink")(
    function* (input: Parameters<EnvironmentAuth["Service"]["createPairingLink"]>[0]) {
      const createdAt = yield* DateTime.now;
      const issued = yield* bootstrapCredentials.issueOneTimeToken({
        scopes: input?.scopes ?? AuthStandardClientScopes,
        subject: input?.subject ?? "one-time-token",
        ...(input?.ttl ? { ttl: input.ttl } : {}),
        ...(input?.label ? { label: input.label } : {}),
        ...(input?.proofKeyThumbprint ? { proofKeyThumbprint: input.proofKeyThumbprint } : {}),
        ...(input?.purpose ? { purpose: input.purpose } : {}),
        ...(input?.mcpApproval ? { mcpApproval: input.mcpApproval } : {}),
        ...(input?.requiresConnectApproval ? { requiresConnectApproval: true } : {}),
      });
      return {
        id: issued.id,
        credential: issued.credential,
        scopes: input?.scopes ?? AuthStandardClientScopes,
        subject: input?.subject ?? "one-time-token",
        ...(issued.label ? { label: issued.label } : {}),
        createdAt: DateTime.toUtc(createdAt),
        expiresAt: DateTime.toUtc(issued.expiresAt),
      } satisfies IssuedPairingLink;
    },
    Effect.mapError((cause) => new ServerAuthPairingLinkCreationError({ cause })),
  );

  const createPairingLinkLocked = Effect.fnUntraced(function* (
    input: Parameters<EnvironmentAuth["Service"]["createPairingLink"]>[0],
  ) {
    // The startup link is for a browser on this machine; every other link lets a device pair.
    if (input?.purpose !== "startup" && !ManagedLimits.allowsRemoteClients(managedPolicy)) {
      return yield* ManagedLimits.refuseRemoteClients(
        managedPolicy,
        "so this server cannot create pairing links",
      );
    }
    return yield* issuePairingLink(input);
  });

  const createPairingLink: EnvironmentAuth["Service"]["createPairingLink"] = Effect.fn(
    "EnvironmentAuth.createPairingLink",
  )(function* (input) {
    if (input?.callerSessionId !== undefined) {
      yield* sessions.verifyActive(input.callerSessionId).pipe(mapSessionVerificationErrors);
    }
    return yield* createPairingLinkLocked(input);
  }, connectTrustLock.withPermits(1));

  const listPairingLinks: EnvironmentAuth["Service"]["listPairingLinks"] = (input) =>
    bootstrapCredentials.listActive().pipe(
      Effect.map((pairingLinks) => {
        const excludedSubjects = input?.excludeSubjects ?? [
          INTERNAL_ADMINISTRATIVE_BOOTSTRAP_SUBJECT,
        ];
        return pairingLinks
          .filter(
            (pairingLink) =>
              !excludedSubjects.includes(pairingLink.subject) &&
              !pairingLink.subject.startsWith(MCP_APPROVAL_SUBJECT_PREFIX),
          )
          .map((link) => ({ ...link, ...authScopeResponse(link.scopes) }))
          .toSorted(
            (left, right) => right.createdAt.epochMilliseconds - left.createdAt.epochMilliseconds,
          );
      }),
      Effect.mapError((cause) => new ServerAuthPairingLinksListError({ cause })),
      Effect.withSpan("EnvironmentAuth.listPairingLinks"),
    );

  const revokePairingLink: EnvironmentAuth["Service"]["revokePairingLink"] = (id) =>
    bootstrapCredentials.revoke(id).pipe(
      connectTrustLock.withPermits(1),
      Effect.mapError((cause) => new ServerAuthPairingLinkRevocationError({ cause })),
      Effect.withSpan("EnvironmentAuth.revokePairingLink"),
    );

  const recordConnectRequest = (pairingLinkId: string, client: AuthClientMetadata | undefined) =>
    client === undefined
      ? Effect.void
      : bootstrapCredentials
          .recordConnectRequestClient(pairingLinkId, client)
          .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));

  const issueConnectCredential: EnvironmentAuth["Service"]["issueConnectCredential"] = Effect.fn(
    "EnvironmentAuth.issueConnectCredential",
    // bottega: Bind mint and account under the same lock as redemption.
  )(function* (input) {
    return yield* issueConnectCredentialLocked(input).pipe(connectTrustLock.withPermits(1));
  });
  // Untraced: the issueConnectCredential span above already covers it.
  const issueConnectCredentialLocked = Effect.fnUntraced(function* ({
    proofKeyThumbprint,
    requireApproval,
    // bottega: Only reuse an approval request for the same relay login.
    relay,
  }: Parameters<EnvironmentAuth["Service"]["issueConnectCredential"]>[0]) {
    const claim = yield* mints.prepare(relay);
    const mustWait =
      requireApproval &&
      !(yield* bootstrapCredentials
        .isConnectDeviceTrusted(proofKeyThumbprint)
        .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause }))));
    if (mustWait) {
      const pending = yield* bootstrapCredentials
        .findPendingConnect(proofKeyThumbprint)
        .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
      if (Option.isSome(pending)) {
        // bottega: An older login cannot inherit the new login's approval.
        if (yield* mints.matches(pending.value.id, claim)) {
          return { credential: pending.value.credential, expiresAt: pending.value.expiresAt };
        }
        yield* bootstrapCredentials
          .revoke(pending.value.id)
          .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
      }
    }
    const issued = yield* createPairingLinkLocked({
      scopes: AuthStandardClientScopes,
      subject: CLOUD_CONNECT_SUBJECT,
      // Long enough for someone to notice the request and approve it.
      ttl: mustWait ? Duration.minutes(10) : Duration.minutes(2),
      label: "Bottega Connect",
      proofKeyThumbprint,
      ...(mustWait ? { requiresConnectApproval: true } : {}),
    });
    // bottega: Nothing leaves the host until the verified identity is durable.
    yield* mints.bind(issued.id, issued.expiresAt.epochMilliseconds, claim);
    return { credential: issued.credential, expiresAt: issued.expiresAt };
  });

  const approveConnectDevice: EnvironmentAuth["Service"]["approveConnectDevice"] = (
    pairingLinkId,
  ) =>
    bootstrapCredentials.approveConnectRequest(pairingLinkId).pipe(
      connectTrustLock.withPermits(1),
      Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
      Effect.withSpan("EnvironmentAuth.approveConnectDevice"),
    );

  const connectRequestsShowingCode: EnvironmentAuth["Service"]["connectRequestsShowingCode"] =
    Effect.fn("EnvironmentAuth.connectRequestsShowingCode")(function* (verificationCode) {
      const wanted = normalizeVerificationCode(verificationCode);
      const links = yield* bootstrapCredentials
        .listActive()
        .pipe(Effect.mapError((cause) => new ServerAuthPairingLinksListError({ cause })));
      return links.flatMap((link) =>
        link.connectDeviceRequest !== undefined &&
        normalizeVerificationCode(link.connectDeviceRequest.verificationCode) === wanted
          ? [link.id]
          : [],
      );
    });

  const listConnectDevices: EnvironmentAuth["Service"]["listConnectDevices"] = () =>
    bootstrapCredentials.listConnectDevices().pipe(
      Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })),
      Effect.withSpan("EnvironmentAuth.listConnectDevices"),
    );

  // bottega: Sign-out already holds the trust lock.
  const revokeConnectDeviceLocked: EnvironmentAuth["Service"]["revokeConnectDevice"] = Effect.fn(
    "EnvironmentAuth.revokeConnectDevice",
  )(function* (proofKeyThumbprint, options) {
    const removed = yield* (
      bootstrapCredentials
        // bottega: A sign-out must leave independent pairing codes usable.
        .revokeConnectDevice(proofKeyThumbprint, options?.connectSessionsOnly)
        .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })))
    );
    const revokedSessions = yield* sessions
      .revokeByProofKey(
        proofKeyThumbprint,
        options?.connectSessionsOnly ? { subject: CLOUD_CONNECT_SUBJECT } : undefined,
      )
      .pipe(Effect.mapError((cause) => new ServerAuthSessionRevocationError({ cause })));
    return removed || revokedSessions > 0;
  });
  // bottega: Both ordinary revocation and sign-out take this lock exactly once.
  const revokeConnectDevice: EnvironmentAuth["Service"]["revokeConnectDevice"] = (key, options) =>
    connectTrustLock.withPermits(1)(revokeConnectDeviceLocked(key, options));

  // bottega: The revocation body lives in Bottega's remote control module; the trust lock
  // serializes it against exchanges and renewals the same way device revocation does.
  const revokeConnectAccess: EnvironmentAuth["Service"]["revokeConnectAccess"] = Effect.fn(
    "EnvironmentAuth.revokeConnectAccess",
  )(function* (options) {
    return yield* revokeConnectAccessFromStores({
      sessions,
      pairingLinks: bootstrapCredentials,
      // bottega: Only account removal forgets approvals. A pause must keep them.
      forgetTrust: options?.forgetTrust === true,
    }).pipe(connectTrustLock.withPermits(1));
  });

  const connectDevicesShowingCode: EnvironmentAuth["Service"]["connectDevicesShowingCode"] =
    Effect.fn("EnvironmentAuth.connectDevicesShowingCode")(function* (verificationCode) {
      const wanted = normalizeVerificationCode(verificationCode);
      return (yield* listConnectDevices()).filter(
        (device) => normalizeVerificationCode(device.verificationCode) === wanted,
      );
    });

  const issueSession: EnvironmentAuth["Service"]["issueSession"] = (input) =>
    sessions
      .issue({
        subject: input?.subject ?? DEFAULT_SESSION_SUBJECT,
        method: "bearer-access-token",
        scopes: input?.scopes ?? AuthStandardClientScopes,
        client: {
          ...(input?.label ? { label: input.label } : {}),
          deviceType: "bot",
        },
        ...(input?.ttl ? { ttl: input.ttl } : {}),
      })
      .pipe(
        Effect.map(
          (issued) =>
            ({
              sessionId: issued.sessionId,
              token: issued.token,
              method: "bearer-access-token",
              scopes: issued.scopes,
              subject: input?.subject ?? DEFAULT_SESSION_SUBJECT,
              client: issued.client,
              expiresAt: DateTime.toUtc(issued.expiresAt),
            }) satisfies IssuedBearerSession,
        ),
        Effect.mapError((cause) => new ServerAuthSessionTokenIssueError({ cause })),
        Effect.withSpan("EnvironmentAuth.issueSession"),
      );

  const listSessions: EnvironmentAuth["Service"]["listSessions"] = () =>
    sessions.listActive().pipe(
      Effect.map((activeSessions) => activeSessions.toSorted(bySessionPriority)),
      Effect.mapError((cause) => new ServerAuthSessionsListError({ cause })),
      Effect.withSpan("EnvironmentAuth.listSessions"),
    );

  const revokeSession: EnvironmentAuth["Service"]["revokeSession"] = (sessionId) =>
    sessions.revoke(sessionId).pipe(
      connectTrustLock.withPermits(1),
      Effect.mapError((cause) => new ServerAuthSessionRevocationError({ cause })),
      Effect.withSpan("EnvironmentAuth.revokeSession"),
    );

  const revokeOtherSessionsExcept = (sessionId: AuthSessionId) =>
    sessions.revokeAllExcept(sessionId).pipe(
      Effect.mapError((cause) => new ServerAuthOtherSessionsRevocationError({ cause })),
      Effect.withSpan("EnvironmentAuth.revokeOtherSessionsExcept"),
    );

  const issuePairingCredential = Effect.fn("EnvironmentAuth.issuePairingCredential")(function* (
    input?: AuthCreatePairingCredentialInput,
    proofKeyThumbprint?: string,
    callerSessionId?: AuthSessionId,
  ) {
    const issued = yield* createPairingLink({
      ...(callerSessionId !== undefined ? { callerSessionId } : {}),
      ...(proofKeyThumbprint ? { proofKeyThumbprint } : {}),
      scopes: input?.access
        ? mcpClientScopes(input.access)
        : (input?.scopes ?? AuthStandardClientScopes),
      subject:
        input?.purpose === "peer-link" && input.access
          ? `${PEER_LINK_PAIRING_SUBJECT_PREFIX}${input.access}`
          : "one-time-token",
      ...(input?.label ? { label: input.label } : {}),
      ...(input?.access && input.purpose !== "peer-link" ? { mcpApproval: input.access } : {}),
    });
    return {
      ...toPairingCredential(issued),
      ...(input?.access ? { access: input.access } : {}),
      ...(input?.access && input.purpose === "peer-link" ? { purpose: input.purpose } : {}),
    };
  }) as EnvironmentAuth["Service"]["issuePairingCredential"];

  const issueStartupPairingCredential: EnvironmentAuth["Service"]["issueStartupPairingCredential"] =
    () => {
      // Unguarded: startup already refused auth policies the managed policy leaves out.
      const fallback = issuePairingLink({
        scopes: AuthAdministrativeClientScopes,
        subject: INTERNAL_ADMINISTRATIVE_BOOTSTRAP_SUBJECT,
        purpose: "startup",
      }).pipe(Effect.map(toPairingCredential));
      if (!devAuth) {
        return fallback.pipe(Effect.withSpan("EnvironmentAuth.issueStartupPairingCredential"));
      }
      return sessions.verify(devAuth.credential).pipe(
        Effect.map(
          (session) =>
            ({
              id: session.sessionId,
              credential: devAuth.credential,
              label: "Reusable dev token",
              expiresAt: DateTime.toUtc(session.expiresAt ?? REUSABLE_DEV_SESSION_EXPIRES_AT),
            }) satisfies AuthPairingCredentialResult,
        ),
        Effect.catch((cause) =>
          SessionStore.isSessionCredentialInvalidError(cause)
            ? fallback
            : Effect.fail(new ServerAuthPairingLinkCreationError({ cause })),
        ),
        Effect.withSpan("EnvironmentAuth.issueStartupPairingCredential"),
      );
    };

  const listClientSessions: EnvironmentAuth["Service"]["listClientSessions"] = (currentSessionId) =>
    listSessions().pipe(
      Effect.map((clientSessions) =>
        clientSessions.map((clientSession): AuthClientSession => ({
          ...clientSession,
          ...authScopeResponse(clientSession.scopes),
          current: clientSession.sessionId === currentSessionId,
        })),
      ),
      Effect.withSpan("EnvironmentAuth.listClientSessions"),
    );

  const proofKeyOf = (sessionId: AuthSessionId) =>
    sessions
      .proofKeyThumbprintOf(sessionId)
      .pipe(Effect.mapError((cause) => new ServerAuthSessionRevocationError({ cause })));

  const revokeClient: EnvironmentAuth["Service"]["revokeClient"] = Effect.fn(
    "EnvironmentAuth.revokeClient",
  )(function* (sessionId) {
    // A T3 Connect device would otherwise mint itself a new session right away.
    return yield* Option.match(yield* proofKeyOf(sessionId), {
      onNone: () => revokeSession(sessionId),
      onSome: (thumbprint) => revokeConnectDevice(thumbprint),
    });
  });

  const revokeClientSession: EnvironmentAuth["Service"]["revokeClientSession"] = Effect.fn(
    "EnvironmentAuth.revokeClientSession",
  )(function* (currentSessionId, targetSessionId) {
    if (currentSessionId === targetSessionId) {
      return yield* new ServerAuthForbiddenOperationError({});
    }
    const targetProofKey = Option.getOrUndefined(yield* proofKeyOf(targetSessionId));
    // Revoking the caller's own device would cut off the caller too.
    if (
      targetProofKey !== undefined &&
      Option.getOrUndefined(yield* proofKeyOf(currentSessionId)) === targetProofKey
    ) {
      return yield* revokeSession(targetSessionId);
    }
    return yield* revokeClient(targetSessionId);
  });

  const revokeOtherClientSessions: EnvironmentAuth["Service"]["revokeOtherClientSessions"] =
    Effect.fn("EnvironmentAuth.revokeOtherClientSessions")(function* (currentSessionId) {
      const currentProofKey = yield* sessions
        .proofKeyThumbprintOf(currentSessionId)
        .pipe(Effect.mapError((cause) => new ServerAuthOtherSessionsRevocationError({ cause })));
      return yield* Effect.gen(function* () {
        yield* bootstrapCredentials
          .revokeConnectDevicesExcept(Option.getOrNull(currentProofKey))
          .pipe(Effect.mapError((cause) => new ServerAuthConnectDevicesError({ cause })));
        return yield* revokeOtherSessionsExcept(currentSessionId);
      }).pipe(
        // Counted last, after unspent links and session rows are gone, so whatever reads the
        // new count can no longer use either.
        Effect.ensuring(Ref.update(otherSessionRevocations, (count) => count + 1)),
        connectTrustLock.withPermits(1),
      );
    });

  const issueStartupPairingUrl: EnvironmentAuth["Service"]["issueStartupPairingUrl"] = (baseUrl) =>
    issueStartupPairingCredential().pipe(
      Effect.map((issued) => {
        const url = new URL(baseUrl);
        url.pathname = "/pair";
        url.searchParams.delete("token");
        url.hash = new URLSearchParams([["token", issued.credential]]).toString();
        return url.toString();
      }),
      Effect.withSpan("EnvironmentAuth.issueStartupPairingUrl"),
    );

  // Only the RPC socket's ticket is bound to the client's proof key. The media
  // routes reuse one ticket across <img>, EventSource and several sockets, and
  // each of those would need its own single-use proof.
  const issueWebSocketTicket: EnvironmentAuth["Service"]["issueWebSocketTicket"] = (
    session,
    input,
  ) =>
    sessions
      .issueWebSocketToken(session.sessionId, {
        ...(input?.use ? { audience: input.use } : {}),
        ...(input?.use === "rpc" && session.proofKeyThumbprint
          ? { proofKeyThumbprint: session.proofKeyThumbprint }
          : {}),
        // bottega: Clamp ticket expiry against the persisted session deadline so clients do not cache past expiry.
        clampToSessionExpiry: true,
      })
      .pipe(
        Effect.mapError((cause) => new ServerAuthWebSocketTokenIssueError({ cause })),
        Effect.map(
          (issued) =>
            ({
              ticket: Redacted.make(issued.token),
              expiresAt: DateTime.toUtc(issued.expiresAt),
            }) satisfies AuthWebSocketTicketResult,
        ),
        Effect.withSpan("EnvironmentAuth.issueWebSocketTicket"),
      );

  const authenticateHttpRequest: EnvironmentAuth["Service"]["authenticateHttpRequest"] = (
    request,
  ) =>
    authenticateRequest(request).pipe(Effect.withSpan("EnvironmentAuth.authenticateHttpRequest"));

  const authenticateWebSocketUpgrade: EnvironmentAuth["Service"]["authenticateWebSocketUpgrade"] =
    Effect.fn("EnvironmentAuth.authenticateWebSocketUpgrade")(function* (request, use) {
      const url = requestUrl(request);
      if (Option.isSome(url)) {
        const query = yield* decodeWebSocketUpgradeQuery(
          Object.fromEntries(url.value.searchParams),
        ).pipe(Effect.orDie);
        const websocketTicket = query.wsTicket && Redacted.value(query.wsTicket);
        if (websocketTicket && websocketTicket.trim().length > 0) {
          const session = yield* sessions
            .verifyWebSocketToken(websocketTicket)
            .pipe(mapSessionVerificationErrors, Effect.flatMap(rejectMcpClientAudience));
          if (session.audience !== undefined && session.audience !== use) {
            return yield* new ServerAuthInvalidCredentialError({
              diagnostic: `WebSocket ticket was issued for the ${session.audience} route.`,
            });
          }
          if (session.proofKeyThumbprint) {
            // WebSocket clients cannot set headers, so the proof travels in the query.
            // The proof hashes the ticket; consuming its jti prevents replay after first use.
            // Only encrypted transport prevents an active interceptor from racing that use.
            const proof = request.headers.dpop ?? (query.dpop && Redacted.value(query.dpop));
            if (!proof) {
              return yield* new ServerAuthInvalidCredentialError({
                diagnostic: "DPoP-bound WebSocket ticket requires a DPoP proof.",
                dpopFailureReason: "invalid_proof",
              });
            }
            yield* verifyRequestDpopProof({
              request,
              proof,
              expectedThumbprint: session.proofKeyThumbprint,
              expectedAccessToken: websocketTicket,
            }).pipe(
              Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
              Effect.provideService(Digest.Digest, digest),
            );
          }
          return {
            sessionId: session.sessionId,
            subject: session.subject,
            method: session.method,
            // bottega: Match HTTP on ticket-based sockets.
            clientSurface: session.client.surface,
            scopes: session.scopes,
            ...(session.proofKeyThumbprint
              ? { proofKeyThumbprint: session.proofKeyThumbprint }
              : {}),
            ...(session.expiresAt ? { expiresAt: session.expiresAt } : {}),
          };
        }
      }

      return yield* authenticateRequest(request);
    });

  /** The expiry of a verified peer link session, moved out when this use finds it a step short. */
  const renewPeerLinkSession = Effect.fnUntraced(function* (
    sessionId: AuthSessionId,
    expiresAt: DateTime.DateTime,
  ) {
    const now = yield* DateTime.now;
    const renewed = DateTime.add(now, {
      milliseconds: Duration.toMillis(MCP_CLIENT_SESSION_TTL),
    });
    if (DateTime.distance(expiresAt, renewed).pipe(Duration.isLessThan(PEER_LINK_RENEWAL_STEP))) {
      return DateTime.toUtc(expiresAt);
    }
    const current = yield* sessions
      .extend(sessionId, renewed, PEER_LINK_RENEWAL_STEP)
      .pipe(mapSessionVerificationErrors);
    // A revoke can land between the verification and the update.
    if (Option.isNone(current)) {
      return yield* new ServerAuthInvalidCredentialError({
        diagnostic: "The peer link session ended before it could be renewed.",
      });
    }
    return current.value;
  });

  // bottega: Share session verification with non-renewing peer checks.
  const authenticateMcpClient: EnvironmentAuth["Service"]["authenticateMcpClient"] = (
    request,
    intent,
  ) => {
    const token = parseBearerToken(request);
    if (token === null) return Effect.fail(new ServerAuthMissingCredentialError({}));
    return sessions.verify(token).pipe(
      mapSessionVerificationErrors,
      Effect.flatMap(
        Effect.fnUntraced(function* (session) {
          if (session.subject !== MCP_CLIENT_SUBJECT || session.method !== "bearer-access-token") {
            return yield* new ServerAuthInvalidCredentialError({
              diagnostic: "Only MCP client sessions are accepted here.",
            });
          }
          const client = {
            sessionId: session.sessionId,
            label: session.client.label ?? "MCP client",
            access: session.scopes.includes(AuthOrchestrationOperateScope)
              ? (session.runtimeModeCeiling ?? "approval-required")
              : "read-only",
            peerLink: session.peerLink === true,
            // bottega: Expose only the peer identity bound to this session.
            ...(session.peerLink ? { peerEnvironmentId: session.client.environmentId } : {}),
          } satisfies McpClientSession;
          // bottega: Background and manual checks must not roll the 30-day window.
          if (intent === "check" || session.peerLink !== true || session.expiresAt === undefined)
            return client;
          return {
            ...client,
            linkExpiresAt: yield* renewPeerLinkSession(session.sessionId, session.expiresAt),
          } satisfies McpClientSession;
        }),
      ),
      Effect.withSpan("EnvironmentAuth.authenticateMcpClient"),
    );
  };

  const revokeMcpClientToken: EnvironmentAuth["Service"]["revokeMcpClientToken"] = Effect.fn(
    "EnvironmentAuth.revokeMcpClientToken",
  )(function* (token) {
    const session = yield* sessions.verify(token).pipe(
      Effect.asSome,
      Effect.catchIf(SessionStore.isSessionCredentialInvalidError, () => Effect.succeedNone),
      Effect.mapError((cause) => new ServerAuthSessionCredentialValidationError({ cause })),
    );
    if (
      Option.isNone(session) ||
      session.value.subject !== MCP_CLIENT_SUBJECT ||
      session.value.method !== "bearer-access-token"
    ) {
      return false;
    }
    return yield* revokeSession(session.value.sessionId);
  });

  const issueMcpClientSession: EnvironmentAuth["Service"]["issueMcpClientSession"] = (input) => {
    const issue = sessions
      .issue({
        subject: MCP_CLIENT_SUBJECT,
        method: "bearer-access-token",
        scopes: mcpClientScopes(input.access),
        ttl: MCP_CLIENT_SESSION_TTL,
        ...(input.access === "read-only" ? {} : { runtimeModeCeiling: input.access }),
        peerLink: input.peerLink,
        client: { ...input.client, label: input.label, deviceType: "bot" },
      })
      .pipe(
        Effect.map((issued) => ({
          sessionId: issued.sessionId,
          token: issued.token,
          expiresAt: issued.expiresAt,
        })),
        Effect.mapError((cause) => new ServerAuthSessionTokenIssueError({ cause })),
      );
    return (
      input.approvedAtRevocationCount === undefined
        ? issue
        : issueUnlessOthersRevokedSince(input.approvedAtRevocationCount, issue)
    ).pipe(Effect.withSpan("EnvironmentAuth.issueMcpClientSession"));
  };

  const consumeMcpApprovalCode: EnvironmentAuth["Service"]["consumeMcpApprovalCode"] = (
    code,
    access,
    peerLink = false,
  ) =>
    resolveBootstrapGrant(code.trim(), {
      requiredScopes: mcpClientScopes(access),
      allowedSubject: `${peerLink ? PEER_LINK_PAIRING_SUBJECT_PREFIX : MCP_APPROVAL_SUBJECT_PREFIX}${access}`,
    }).pipe(
      Effect.catchTags({
        ServerAuthInvalidCredentialError: () =>
          Effect.fail(new ServerAuthMcpApprovalCodeError({ reason: "unknown_or_used" })),
        ServerAuthConnectApprovalPendingError: () =>
          Effect.fail(new ServerAuthMcpApprovalCodeError({ reason: "unknown_or_used" })),
        ServerAuthScopeNotGrantedError: () =>
          Effect.fail(new ServerAuthMcpApprovalCodeError({ reason: "insufficient_scope" })),
      }),
      Effect.flatMap((grant) =>
        grant.method !== "one-time-token" && grant.method !== "reusable-dev-token"
          ? Effect.fail(new ServerAuthMcpApprovalCodeError({ reason: "not_a_pairing_code" }))
          : Effect.succeed(mcpApprovalLevel(grant.subject) ?? access),
      ),
      Effect.withSpan("EnvironmentAuth.consumeMcpApprovalCode"),
    );

  yield* revokePairedClientsThePolicyDisallows(managedPolicy, {
    sessions,
    pairingLinks: bootstrapCredentials,
  });

  // bottega: Resume an interrupted Connect revocation at every startup: an off member never
  // holds Connect access. A computer that is not linked at all is untouched.
  if (yield* isRemoteControlOffMember(secretStore)) {
    yield* revokeConnectAccessFromStores({
      sessions,
      pairingLinks: bootstrapCredentials,
    });
  }

  return EnvironmentAuth.of({
    getDescriptor: Effect.fn("EnvironmentAuth.getDescriptor")(function () {
      return Effect.succeed(descriptor);
    }),
    getSessionState,
    createBrowserSession,
    exchangeBootstrapCredentialForAccessToken,
    renewAccessToken,
    createPairingLink,
    issueConnectCredential,
    // bottega: Share the check window with the relay lifecycle.
    connectChecks: sessions.connectChecks,
    // bottega: Inside the trust lock revoke only the sessions selected for this login.
    disconnectDeviceNotice: makeNoticeDisconnect(
      { listConnectDevices, revokeConnectDevice: revokeConnectDeviceLocked },
      connectTrustLock,
    ),
    signOutConnectDevice: makeConnectSignOut(
      {
        listConnectDevices,
        listSessions,
        revokeConnectDevice: revokeConnectDeviceLocked,
        revokeClient: (id) =>
          sessions
            .revoke(id)
            .pipe(Effect.mapError((cause) => new ServerAuthSessionRevocationError({ cause }))),
      },
      connectTrustLock,
      connectStore,
      secretStore,
    ),
    approveConnectDevice,
    connectRequestsShowingCode,
    listConnectDevices,
    revokeConnectDevice,
    revokeConnectAccess,
    connectDevicesShowingCode,
    issuePairingCredential,
    issueStartupPairingCredential,
    listPairingLinks,
    revokePairingLink,
    issueSession,
    listSessions,
    revokeSession,
    listClientSessions,
    revokeClient,
    revokeClientSession,
    revokeOtherClientSessions,
    authenticateHttpRequest,
    authenticateWebSocketUpgrade,
    issueWebSocketTicket,
    issueStartupPairingUrl,
    authenticateMcpClient,
    revokeMcpClientToken,
    otherSessionRevocationCount: Ref.get(otherSessionRevocations),
    issueMcpClientSession,
    consumeMcpApprovalCode,
  });
});

const isMcpClientAccess = Schema.is(AuthMcpClientAccess);

const normalizeVerificationCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, "");

/** The level an approval code's subject names, or undefined for any other code. */
const mcpApprovalLevel = (subject: string): AuthMcpClientAccess | undefined => {
  const level = subject.startsWith(MCP_APPROVAL_SUBJECT_PREFIX)
    ? subject.slice(MCP_APPROVAL_SUBJECT_PREFIX.length)
    : undefined;
  return isMcpClientAccess(level) ? level : undefined;
};

/** Subjects of sessions and links a pairing link created, keyed by how the client paired. */
const LINK_PAIRED_SUBJECTS = { link: "one-time-token", connect: CLOUD_CONNECT_SUBJECT } as const;

/**
 * Revokes sessions and unused links from pairing the policy no longer allows, so a policy rolled
 * out to a machine that already had phones paired takes effect on the next start.
 */
const revokePairedClientsThePolicyDisallows = Effect.fn(
  "EnvironmentAuth.revokePairedClientsThePolicyDisallows",
)(function* (
  policy: ManagedPolicy.ManagedPolicy["Service"],
  stores: {
    readonly sessions: SessionStore.SessionStore["Service"];
    readonly pairingLinks: PairingGrantStore.PairingGrantStore["Service"];
  },
) {
  const remoteAllowed = ManagedLimits.allowsRemoteClients(policy);
  const disallowed = new Set<string>();
  if (!remoteAllowed) disallowed.add(LINK_PAIRED_SUBJECTS.link);
  if (!ManagedLimits.allowsConnect(policy)) disallowed.add(LINK_PAIRED_SUBJECTS.connect);
  if (disallowed.size === 0) return;
  const sessions = (yield* stores.sessions.listActive()).filter(
    (session) =>
      disallowed.has(session.subject) ||
      // The startup link also pairs browsers on this machine; only a device elsewhere goes.
      (!remoteAllowed &&
        session.subject === INTERNAL_ADMINISTRATIVE_BOOTSTRAP_SUBJECT &&
        session.client.ipAddress !== undefined &&
        !isLocalLoopbackHost(session.client.ipAddress)),
  );
  const links = (yield* stores.pairingLinks.listActive()).filter(
    (link) =>
      disallowed.has(link.subject) ||
      // Approval codes let an agent elsewhere sign in, as plain codes do.
      (!remoteAllowed && link.subject.startsWith(MCP_APPROVAL_SUBJECT_PREFIX)),
  );
  yield* Effect.forEach(sessions, (session) => stores.sessions.revoke(session.sessionId), {
    discard: true,
  });
  yield* Effect.forEach(links, (link) => stores.pairingLinks.revoke(link.id), { discard: true });
  if (sessions.length > 0 || links.length > 0) {
    yield* Effect.logInfo("Revoked clients the managed policy does not allow.", {
      sessions: sessions.length,
      pairingLinks: links.length,
    });
  }
});

export const layer = Layer.effect(EnvironmentAuth, make).pipe(
  Layer.provideMerge(PairingGrantStore.layer),
  Layer.provideMerge(SessionStore.layer),
  Layer.provideMerge(EnvironmentAuthPolicy.layer),
);

const layerStorage = Layer.mergeAll(ServerSecretStore.layer, SqlitePersistence.layerCliConfig);

export const layerRuntime = layer.pipe(
  Layer.provideMerge(ManagedPolicy.layer),
  Layer.provideMerge(layerStorage),
  Layer.provideMerge(ServerEnvironment.layerIdentity),
);
