/**
 * [INPUT]: Effect Schema, shared identifiers and schemas, the Open Artifact type catalog, and Bottega project move, sidebar, in-place action card, and inline question contracts.
 * [OUTPUT]: Host contracts for chat, the sidebar, Apps, project data and moves, actions, artifacts, folders, previews and commands. Connect contracts cover remote control, delegation, sign-out, device notices and billing.
 * [POS]: Bottega contracts and durable chat links shared by the host, agents, and clients.
 * [PROTOCOL]: Update this header when making changes.
 */

/** Stable failure details remain readable on clients without localized service errors. */
export const mobileGenerationFailure = {
  queue: "The queue or its AI service changed. Review the messages before sending again.",
  schedule: "Review the AI service before enabling this task again.",
  changed: "The selected review service changed. Review the new selection and try again.",
  unavailable: "The selected service is unavailable. No fallback was used.",
} as const;

import { approvedAiFields } from "./bottegaAiSharing.ts";
import { BaseRecordKey, BaseViewScope } from "./bottegaBaseAccess.ts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import {
  maxBaseHeaderTextLength,
  maxBaseMenuDescriptionLength,
  maxBaseSearchItems,
  maxBaseSearchTextLength,
  maxBaseTableNameLength,
} from "./baseRoutes.ts";
import { PastedTextAttachmentSource, SnapShotSource } from "./chatAttachment.ts";
import {
  EnvironmentId,
  IsoDateTime,
  MessageId,
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ProviderThreadId,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
  TurnItemId,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import type { OrchestrationV2AppThread, OrchestrationV2ThreadShell } from "./orchestrationV2.ts";
import { AppBrowserErrorCode, AppBrowserManifest } from "./bottegaAppBrowser.ts";
import {
  AppDataId,
  ProjectDbApplyRetentionOptions,
  ProjectDbPreviewRetentionOptions,
  ProjectDbTableVisibilityOptions,
  ProjectDbTransactionOptions,
} from "./bottegaAppData.ts";
import { AppClientSurface } from "./auth.ts";
import { ProviderOptionDescriptor } from "./model.ts";
import { ProjectFileRef, ProjectFileVersion, validAppPath } from "./bottegaWorkspace.ts";
import { InstalledAppSnapshotSummary, InstalledAppSummary } from "./bottegaInstalledApps.ts";
import { OPEN_ARTIFACT_TYPE_IDS } from "./openArtifactTypes.ts";
import {
  PREVIEW_URL_MAX_LENGTH,
  PreviewRuntime,
  PreviewSessionSnapshot,
  PreviewTabId,
} from "./preview.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

export { OPEN_ARTIFACT_TYPE_IDS, isOpenArtifactTypeId } from "./openArtifactTypes.ts";
export type { OpenArtifactTypeId } from "./openArtifactTypes.ts";
export * from "./bottegaConnectRevocations.ts";
export * from "./bottegaPeerLink.ts";
export * from "./bottegaProjectMove.ts";
export * from "./bottegaSidebar.ts";
export * from "./bottegaActionCards.ts";
export * from "./bottegaAppBrowser.ts";
export * from "./bottegaAppData.ts";
export * from "./bottegaBaseAccess.ts";
export * from "./bottegaInstalledApps.ts";
export * from "./bottegaWorkspace.ts";
export * from "./bottegaAiSharing.ts";
export * from "./bottegaAppSources.ts";
export * from "./bottegaInlineQuestions.ts";
export * from "./bottegaDeviceNotices.ts";
export * from "./bottegaOpenArtifactTemplates.ts";
export * from "./projectFilePath.ts";

export const MAX_SNOOZE_NOTE_LENGTH = 2000;
export const SnoozeNote = TrimmedNonEmptyString.check(Schema.isMaxLength(MAX_SNOOZE_NOTE_LENGTH));
export const SnoozeLetter = Schema.Struct({
  text: SnoozeNote,
  sentAt: IsoDateTime,
  /** Keep the delivery time when a later action clears the snooze. */
  wokeAt: Schema.optional(IsoDateTime),
});
export type SnoozeLetter = typeof SnoozeLetter.Type;

/** A private timeline entry. A reply anchors it even if the client's clock differs. */
export const SnoozeReceipt = Schema.Struct({
  ...SnoozeLetter.fields,
  wokeAt: IsoDateTime,
  receivedAt: IsoDateTime,
  beforeMessageId: Schema.optional(MessageId),
});
export type SnoozeReceipt = typeof SnoozeReceipt.Type;

export function makeSnoozeLetter(
  input: {
    readonly snoozeNote?: string | undefined;
    readonly restoreLetterSentAt?: string | undefined;
  },
  now: DateTime.Utc,
): SnoozeLetter | null {
  return input.snoozeNote
    ? { text: input.snoozeNote, sentAt: input.restoreLetterSentAt ?? DateTime.formatIso(now) }
    : null;
}

/** A question or failure already present at snooze time must not deliver a new letter. */
function attentionWakeAt(thread: OrchestrationV2ThreadShell): DateTime.Utc | null {
  const request = thread.pendingRuntimeRequest;
  const since = thread.snoozedAt;
  const fresh = (time: DateTime.Utc) => !since || DateTime.isGreaterThan(time, since);
  let wokeAt =
    request && (request.kind !== "user_input" || fresh(request.createdAt))
      ? request.createdAt
      : null;
  const failedAt = thread.status === "failed" ? thread.latestRunCompletedAt : null;
  if (failedAt && fresh(failedAt)) wokeAt = wokeAt ? DateTime.max(wokeAt, failedAt) : failedAt;
  for (const task of thread.pendingBackgroundTasks ?? []) {
    if (!task.needsUserAction) continue;
    const at = task.needsUserActionAt
      ? DateTime.makeUnsafe(task.needsUserActionAt)
      : thread.updatedAt;
    if (fresh(at)) wokeAt = wokeAt ? DateTime.max(wokeAt, at) : at;
  }
  return wokeAt ?? ((thread.pendingGuestMessageCount ?? 0) > 0 ? thread.updatedAt : null);
}

/** Removing a timer must preserve a letter already shown to the user and its original wake time. */
export function deliveredSnoozeLetter(
  thread: OrchestrationV2ThreadShell | OrchestrationV2AppThread,
  now: DateTime.Utc,
): SnoozeLetter | null {
  const letter = thread.snoozeLetter;
  if (!letter || letter.wokeAt) return letter ?? null;
  const deadline = thread.snoozedUntil;
  if (!deadline) return null;
  const early = "pendingRuntimeRequest" in thread ? attentionWakeAt(thread) : null;
  const wokeAt = early ?? (DateTime.isLessThanOrEqualTo(deadline, now) ? deadline : null);
  return wokeAt ? { ...letter, wokeAt: DateTime.formatIso(wokeAt) } : null;
}

export const ConnectPeerRefusalReason = Schema.Literals(["signed_out", "disconnected"]);
export type ConnectPeerRefusalReason = typeof ConnectPeerRefusalReason.Type;

/**
 * What `bottega connect remote on` gets from the host. The account's tunnel limit, and a link
 * the relay made whose tunnel did not start on the host, are answers the command line names,
 * so they are results and not errors.
 */
export const EnvironmentRemoteControlTurnOnResult = Schema.Union([
  Schema.Struct({ status: Schema.Literal("on") }),
  Schema.Struct({ status: Schema.Literal("tunnel_limit"), limit: Schema.Number }),
  Schema.Struct({ status: Schema.Literal("connector_not_started") }),
  /** The account's plan still refuses the computer: it stays paused and asks again by itself. */
  Schema.Struct({ status: Schema.Literal("paused") }),
]);
export type EnvironmentRemoteControlTurnOnResult = typeof EnvironmentRemoteControlTurnOnResult.Type;

/**
 * The remote control of a computer, as the computer holds it. "paused": the user's choice is
 * still "on", but the account's plan has ended or has no place for the computer. Nothing
 * connects to it, and it turns on again by itself when the plan allows it.
 */
export const EnvironmentRemoteControlState = Schema.Literals(["on", "off", "paused"]);
export type EnvironmentRemoteControlState = typeof EnvironmentRemoteControlState.Type;

export const AuthSignOutConnectDeviceInput = Schema.Struct({
  key: Schema.optionalKey(TrimmedNonEmptyString),
  proofKeyThumbprint: Schema.optionalKey(TrimmedNonEmptyString),
  environmentId: Schema.optionalKey(EnvironmentId),
  signInId: Schema.optionalKey(TrimmedNonEmptyString),
});
export type AuthSignOutConnectDeviceInput = typeof AuthSignOutConnectDeviceInput.Type;

export const AuthSignOutConnectDeviceResult = Schema.Struct({
  revoked: Schema.Boolean,
  resolvedProofKeyThumbprint: Schema.optionalKey(TrimmedNonEmptyString),
  resolvedSignInId: Schema.optionalKey(TrimmedNonEmptyString),
});
export type AuthSignOutConnectDeviceResult = typeof AuthSignOutConnectDeviceResult.Type;

// ── Bottega Connect: the remote control reservation (relay wire shapes) ──────────────────────
// Only the first computer of an account turns remote control on at sign-in. relay.ts adds the
// two endpoints and the link request's optional reservation id.

export const RelayRemoteControlReservationId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^rcr_[A-Za-z0-9_-]{16,59}$/u),
);
export type RelayRemoteControlReservationId = typeof RelayRemoteControlReservationId.Type;

/**
 * "open": no computer of the account has remote control on and no other computer holds a
 * reservation, so this computer may turn it on and names `requestId` in its link request.
 * "closed": the computer joins the account with remote control off.
 */
export const RelayRemoteControlReservationResponse = Schema.Union([
  Schema.Struct({
    decision: Schema.Literal("open"),
    requestId: RelayRemoteControlReservationId,
    expiresAt: TrimmedNonEmptyString,
  }),
  Schema.Struct({ decision: Schema.Literal("closed") }),
]);
export type RelayRemoteControlReservationResponse =
  typeof RelayRemoteControlReservationResponse.Type;

/** The request id is part of the address: a late release with an old id finds nothing to release. */
export const RelayRemoteControlReservationParams = Schema.Struct({
  environmentId: EnvironmentId,
  requestId: RelayRemoteControlReservationId,
});

/**
 * The link named a reservation that is missing, expired, or another computer's, and meanwhile
 * another computer turned remote control on or reserved it. The computer links without a tunnel.
 */
export class RelayRemoteControlReservationInvalidError extends Schema.TaggedError<RelayRemoteControlReservationInvalidError>()(
  "RelayRemoteControlReservationInvalidError",
  {
    code: Schema.Literal("remote_control_reservation_invalid"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The remote control reservation is no longer valid";
  }
}

// ── Bottega Connect: the remote control swap (relay wire shapes) ─────────────────────────────
// On a full account a computer takes the place of another one in two steps. relay.ts adds the
// three endpoints and the swap id that the link request and the computer's config carry.

export const RelayRemoteControlSwapId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^rcs_[A-Za-z0-9_-]{16,59}$/u),
);
export type RelayRemoteControlSwapId = typeof RelayRemoteControlSwapId.Type;

/** The computer of the account that turns off when the swap is confirmed. */
export const RelayRemoteControlSwapPrepareRequest = Schema.Struct({
  replacedEnvironmentId: EnvironmentId,
});
export type RelayRemoteControlSwapPrepareRequest = typeof RelayRemoteControlSwapPrepareRequest.Type;

/**
 * The swap is pending until `expiresAt`. The new computer names `requestId` in its link request
 * and, once its tunnel is connected, in its confirmation.
 */
export const RelayRemoteControlSwapPrepareResponse = Schema.Struct({
  requestId: RelayRemoteControlSwapId,
  expiresAt: TrimmedNonEmptyString,
});
export type RelayRemoteControlSwapPrepareResponse =
  typeof RelayRemoteControlSwapPrepareResponse.Type;

/** The request id is part of the address: a late cancel with an old id finds nothing to cancel. */
export const RelayRemoteControlSwapParams = Schema.Struct({
  environmentId: EnvironmentId,
  requestId: RelayRemoteControlSwapId,
});

/** Sent by the new computer itself, with its environment credential. */
export const RelayRemoteControlSwapConfirmRequest = Schema.Struct({
  cloudUserId: TrimmedNonEmptyString,
  requestId: RelayRemoteControlSwapId,
});
export type RelayRemoteControlSwapConfirmRequest = typeof RelayRemoteControlSwapConfirmRequest.Type;

/** The account has room: the computer turns remote control on with an ordinary link. */
export class RelayRemoteControlSwapNotFullError extends Schema.TaggedError<RelayRemoteControlSwapNotFullError>()(
  "RelayRemoteControlSwapNotFullError",
  {
    code: Schema.Literal("remote_control_swap_not_full"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The account has room for this computer, so nothing needs to be replaced";
  }
}

/** The computer to replace does not have remote control on in this account. */
export class RelayRemoteControlSwapReplacedNotOnError extends Schema.TaggedError<RelayRemoteControlSwapReplacedNotOnError>()(
  "RelayRemoteControlSwapReplacedNotOnError",
  {
    code: Schema.Literal("remote_control_swap_replaced_not_on"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "Remote control is not on for the computer to replace";
  }
}

/** One of the two computers is part of another swap that is not finished. */
export class RelayRemoteControlSwapPendingError extends Schema.TaggedError<RelayRemoteControlSwapPendingError>()(
  "RelayRemoteControlSwapPendingError",
  {
    code: Schema.Literal("remote_control_swap_pending"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "Another remote control swap of this account is not finished";
  }
}

/**
 * The swap with this request id does not hold: it is unknown, expired, cancelled, or the two
 * computers are no longer as they were. The relay has withdrawn what the swap made, and the
 * computer to replace is untouched.
 */
export class RelayRemoteControlSwapInvalidError extends Schema.TaggedError<RelayRemoteControlSwapInvalidError>()(
  "RelayRemoteControlSwapInvalidError",
  {
    code: Schema.Literal("remote_control_swap_invalid"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "The remote control swap is no longer valid";
  }
}

// ── Bottega Connect: billing (relay wire shapes) ─────────────────────────────────────────────
// The relay asks Bottega's billing service what an account may use and passes the answer on.
// relay.ts adds the endpoints. The relay answers "off" while billing is not turned on, and then
// none of the errors below can occur. Prices are never written here: they come from the service.

export const BillingStatus = Schema.Literals(["none", "trial", "paid", "expired"]);
export type BillingStatus = typeof BillingStatus.Type;

export const BillingPlan = Schema.Literals(["basic", "pro"]);
export type BillingPlan = typeof BillingPlan.Type;

export const BillingOffer = Schema.Literals(["basic", "pro", "upgrade-pro"]);
export type BillingOffer = typeof BillingOffer.Type;

/** One thing the account can buy now. `amountMinor` is tax-exclusive, in minor units. */
export const BillingOfferView = Schema.Struct({
  offer: BillingOffer,
  name: Schema.String,
  currency: Schema.String,
  amountMinor: NonNegativeInt,
});
export type BillingOfferView = typeof BillingOfferView.Type;

/** A computer of the account whose remote control is on, as the account's listing names it. */
export const RelayPlanComputer = Schema.Struct({
  environmentId: EnvironmentId,
  name: TrimmedNonEmptyString,
});
export type RelayPlanComputer = typeof RelayPlanComputer.Type;

/** What the account's plan is now. Times are ISO 8601 strings in UTC. */
export const RelayClientPlanResponse = Schema.Union([
  Schema.Struct({ billing: Schema.Literal("off") }),
  Schema.Struct({
    billing: Schema.Literal("on"),
    status: BillingStatus,
    plan: Schema.NullOr(BillingPlan),
    /** Computers that may have remote control on. */
    limit: NonNegativeInt,
    trialEndsAt: Schema.NullOr(IsoDateTime),
    validUntil: Schema.NullOr(IsoDateTime),
    expiredAt: Schema.NullOr(IsoDateTime),
    /** Goes up each time the account's entitlement changes. */
    version: NonNegativeInt,
    computersOn: Schema.Array(RelayPlanComputer),
    offers: Schema.Array(BillingOfferView),
  }),
]);
export type RelayClientPlanResponse = typeof RelayClientPlanResponse.Type;

/** A BCP 47 tag of the client's language, for the checkout page. */
const BillingLocale = TrimmedNonEmptyString.check(Schema.isMaxLength(35));

export const RelayPlanPurchaseLinkRequest = Schema.Struct({
  offer: BillingOffer,
  /** The computer the purchase is started on. */
  environmentId: Schema.optionalKey(EnvironmentId),
  /** The computer the user chose to keep. */
  keepEnvironmentId: Schema.optionalKey(EnvironmentId),
  locale: BillingLocale,
  /** The `version` the client saw when the user clicked. */
  seenVersion: Schema.optionalKey(NonNegativeInt),
});
export type RelayPlanPurchaseLinkRequest = typeof RelayPlanPurchaseLinkRequest.Type;

export const RelayPlanOrdersLinkRequest = Schema.Struct({ locale: BillingLocale });
export type RelayPlanOrdersLinkRequest = typeof RelayPlanOrdersLinkRequest.Type;

/** A link the browser opens. It is valid for 10 minutes. */
export const RelayPlanLinkResponse = Schema.Struct({ url: Schema.String });
export type RelayPlanLinkResponse = typeof RelayPlanLinkResponse.Type;

export const RelayPlanPurchaseParams = Schema.Struct({
  purchaseId: TrimmedNonEmptyString.check(Schema.isMaxLength(191)),
});

/**
 * "pending": the checkout was opened and no order is recorded yet. "recorded": the order was
 * handled, and `outcome` says whether it gives entitlement ("active") or waits for a check
 * ("review"). "expired": the checkout expired unpaid. "unknown": the account has no such purchase.
 */
export const RelayPlanPurchaseStatusResponse = Schema.Struct({
  state: Schema.Literals(["pending", "recorded", "expired", "unknown"]),
  outcome: Schema.optionalKey(Schema.Literals(["active", "review"])),
});
export type RelayPlanPurchaseStatusResponse = typeof RelayPlanPurchaseStatusResponse.Type;

/** The list prices, with no account. */
export const RelayPublicOffersResponse = Schema.Struct({
  billing: Schema.Literals(["off", "on"]),
  offers: Schema.Array(BillingOfferView),
});
export type RelayPublicOffersResponse = typeof RelayPublicOffersResponse.Type;

/**
 * When a computer reads its plan again by itself, also one whose remote control is off: the
 * end of a trial or a paid plan, or, with billing off, the planned start of billing plus the
 * computer's own delay of up to 10 minutes. Null when there is none; an older relay omits it.
 */
export const RelayPlanNextCheckAt = Schema.optionalKey(Schema.NullOr(IsoDateTime));

/**
 * What a computer reads about its account's plan. A computer sets its one timer to
 * `planNextCheckAt`, the field the link and the tunnel recovery also carry. `nextCheckAt` is
 * what that time is made from: the planned start of billing as it is configured, or the next
 * moment the billing service's answer changes by time alone.
 */
export const RelayEnvironmentPlanResponse = Schema.Union([
  Schema.Struct({
    billing: Schema.Literal("off"),
    nextCheckAt: Schema.NullOr(IsoDateTime),
    planNextCheckAt: RelayPlanNextCheckAt,
  }),
  Schema.Struct({
    billing: Schema.Literal("on"),
    remoteControl: Schema.Literal("off"),
    planNextCheckAt: RelayPlanNextCheckAt,
  }),
  Schema.Struct({
    billing: Schema.Literal("on"),
    remoteControl: Schema.Literal("on"),
    status: BillingStatus,
    expiredAt: Schema.NullOr(IsoDateTime),
    nextCheckAt: Schema.NullOr(IsoDateTime),
    planNextCheckAt: RelayPlanNextCheckAt,
  }),
]);
export type RelayEnvironmentPlanResponse = typeof RelayEnvironmentPlanResponse.Type;

/**
 * When a computer that the plan refused asks for its tunnel again. Only the tunnel recovery
 * sends it: a link is asked for by a person, who decides when to try again.
 */
const RelayPlanRetryAt = Schema.optionalKey(IsoDateTime);

/**
 * The account's plan has ended: no computer may turn remote control on, and no device gets a
 * credential to connect to one.
 */
export class RelayPlanExpiredError extends Schema.TaggedError<RelayPlanExpiredError>()(
  "RelayPlanExpiredError",
  {
    code: Schema.Literal("plan_expired"),
    expiredAt: Schema.NullOr(IsoDateTime),
    retryAt: RelayPlanRetryAt,
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 403 },
) {
  override get message(): string {
    return "The relay refused to turn remote control on";
  }
}

/** As many computers of the account have remote control on as its plan allows. */
export class RelayPlanFullError extends Schema.TaggedError<RelayPlanFullError>()(
  "RelayPlanFullError",
  {
    code: Schema.Literal("plan_full"),
    limit: NonNegativeInt,
    computersOn: Schema.Array(RelayPlanComputer),
    retryAt: RelayPlanRetryAt,
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 403 },
) {
  override get message(): string {
    return `Every computer of the account's plan is in use (limit ${this.limit})`;
  }
}

/** The request needs billing, and billing is not turned on at this relay. */
export class RelayBillingOffError extends Schema.TaggedError<RelayBillingOffError>()(
  "RelayBillingOffError",
  {
    code: Schema.Literal("billing_off"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 409 },
) {
  override get message(): string {
    return "Billing is not turned on";
  }
}

/** A purchase named a computer that is not one of the account's computers. */
export class RelayPlanComputerNotFoundError extends Schema.TaggedError<RelayPlanComputerNotFoundError>()(
  "RelayPlanComputerNotFoundError",
  {
    code: Schema.Literal("plan_computer_not_found"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 404 },
) {
  override get message(): string {
    return "The computer is not one of this account's computers";
  }
}

/** Too many requests for the list prices from one address. */
export class RelayOffersRateLimitedError extends Schema.TaggedError<RelayOffersRateLimitedError>()(
  "RelayOffersRateLimitedError",
  {
    code: Schema.Literal("offers_rate_limited"),
    traceId: TrimmedNonEmptyString,
  },
  { httpApiStatus: 429 },
) {
  override get message(): string {
    return "Too many requests for the plans";
  }
}

export const AuthRevokePeerLinkSessionsInput = Schema.Struct({
  environmentId: EnvironmentId,
});
export type AuthRevokePeerLinkSessionsInput = typeof AuthRevokePeerLinkSessionsInput.Type;

export const AuthRevokePeerLinkSessionsResult = Schema.Struct({
  revokedCount: NonNegativeInt,
  /** Remaining active bot MCP sessions without `client.environmentId` (e.g. pre-upgrade peer links). */
  unattributedRemaining: Schema.optionalKey(NonNegativeInt),
});
export type AuthRevokePeerLinkSessionsResult = typeof AuthRevokePeerLinkSessionsResult.Type;

// Web and native crop the exposed edges without resizing the photos inside the frames.
export const MESSAGE_IMAGE_STACK = {
  layers: [
    { offset: 0, angle: 0, width: 1, height: 1 },
    { offset: 9, angle: 2, width: 0.94, height: 0.9 },
    { offset: 15, angle: 3.5, width: 0.88, height: 0.8 },
  ],
  pairInset: 12,
  groupInset: 20,
  gap: 8,
  easing: [0.645, 0.045, 0.355, 1],
  expandMs: 220,
  collapseMs: 180,
  fadeOutMs: 50,
  fadeInMs: 80,
} as const;

export const MAX_STASH_ENTRIES = 100;
export const PromptStashId = TrimmedNonEmptyString.check(Schema.isMaxLength(128));
export const PersistedComposerImageAttachment = Schema.Struct({
  editableSketch: Schema.optionalKey(Schema.Literal(true)),
  id: Schema.String,
  name: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Schema.Number,
  source: Schema.optional(SnapShotSource),
  dataUrl: Schema.String,
});
export type PersistedComposerImageAttachment = typeof PersistedComposerImageAttachment.Type;
export const PersistedComposerFileAttachment = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Schema.Number,
  attachmentId: Schema.String,
  environmentId: EnvironmentId,
  source: Schema.optional(PastedTextAttachmentSource),
});
export type PersistedComposerFileAttachment = typeof PersistedComposerFileAttachment.Type;

export const PromptStashSaveResult = Schema.Literals(["saved", "taken", "full"]);
export class PromptStashError extends Schema.TaggedError<PromptStashError>()("PromptStashError", {
  message: Schema.String,
}) {}

export const GetContextBreakdownInput = Schema.Struct({
  threadId: ThreadId,
  providerThreadId: ProviderThreadId,
});
export type GetContextBreakdownInput = typeof GetContextBreakdownInput.Type;

export const ContextBreakdown = Schema.Struct({
  usedTokens: NonNegativeInt,
  maxTokens: PositiveInt,
  measuredAt: IsoDateTime,
  autoCompactThreshold: Schema.optionalKey(PositiveInt),
  categories: Schema.Array(
    Schema.Struct({
      id: Schema.optionalKey(TrimmedNonEmptyString),
      label: TrimmedNonEmptyString,
      kind: Schema.Literals(["used", "buffer", "free", "deferred"]),
      tokens: NonNegativeInt,
    }),
  ),
  mcpToolCount: Schema.optionalKey(NonNegativeInt),
  memoryFileCount: Schema.optionalKey(NonNegativeInt),
});
export type ContextBreakdown = typeof ContextBreakdown.Type;

export const StopBackgroundCommandsInput = Schema.Struct({
  threadId: ThreadId,
  taskIds: Schema.Array(TrimmedNonEmptyString).check(Schema.isMinLength(1)),
});
export type StopBackgroundCommandsInput = typeof StopBackgroundCommandsInput.Type;

export class StopBackgroundCommandsError extends Schema.TaggedError<StopBackgroundCommandsError>()(
  "StopBackgroundCommandsError",
  { threadId: ThreadId, message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

export const WebsitePreviewInput = Schema.Struct({
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(4096)),
});

export const WEBSITE_PREVIEW_MAX_IMAGE_BYTES = 512 * 1024;
export const WebsitePreviewImageMimeType = Schema.Literals([
  "image/avif",
  "image/bmp",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);
const WebsitePreviewImage = Schema.Struct({
  mimeType: WebsitePreviewImageMimeType,
  base64: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4 * Math.ceil(WEBSITE_PREVIEW_MAX_IMAGE_BYTES / 3)),
  ),
});
export type WebsitePreviewImage = typeof WebsitePreviewImage.Type;

export const WebsitePreviewResult = Schema.NullOr(
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("website"),
      title: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
      description: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(400))),
      image: Schema.optionalKey(WebsitePreviewImage),
    }),
    Schema.Struct({ kind: Schema.Literal("image"), image: WebsitePreviewImage }),
  ]),
);
export type WebsitePreviewResult = typeof WebsitePreviewResult.Type;

export const BOTTEGA_BASE_TOOLS = {
  listTables: "bottega_base_list_tables",
  query: "bottega_base_query",
  exec: "bottega_base_exec",
  createTable: "bottega_base_create_table",
  migrate: "bottega_base_migrate",
  attachFile: "bottega_base_attach_file",
  updateAttachments: "bottega_base_update_attachments",
} as const;

export const BaseTableRef = Schema.Struct({ projectId: ProjectId, name: TrimmedNonEmptyString });
export type BaseTableRef = typeof BaseTableRef.Type;

export const BOTTEGA_APP_TOOLS = {
  create: "bottega_app_create",
  check: "bottega_app_check",
  publish: "bottega_app_publish",
  errors: "bottega_app_errors",
} as const;

export const OpenArtifactId = Schema.String.check(Schema.isPattern(/^art_[0-9a-z]{10,40}$/));
export const OpenArtifactTypeIdSchema = Schema.Literals(OPEN_ARTIFACT_TYPE_IDS);

export const isOpenArtifactId = Schema.is(OpenArtifactId);
const artifactHref = /^open-artifacts?:\/\/artifact\/([^/]+)$/;
const legacyArtifactHref =
  /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/a\/([^/?#]+)\/?(?:\?panel=export)?(?:#\S*)?$/;

export function openArtifactHref(id: typeof OpenArtifactId.Type): string {
  return `open-artifact://artifact/${id}`;
}

export function parseOpenArtifactHref(href: string): typeof OpenArtifactId.Type | null {
  const id = artifactHref.exec(href)?.[1];
  return isOpenArtifactId(id) ? id : null;
}

/** Only chat accepts historical loopback links. Never use their address to open the editor. */
export function parseOpenArtifactLink(href: string): typeof OpenArtifactId.Type | null {
  if (!href.startsWith("http:")) return parseOpenArtifactHref(href);
  const match = legacyArtifactHref.exec(href);
  return match && Number(match[1]) <= 65535 && isOpenArtifactId(match[2]) ? match[2] : null;
}

// A link can point to an authorized artifact without a visible card in this conversation.
export const ARTIFACT_REFERENCE_PREFIX = "group-artifact-";
export function artifactReferenceItemId(id: typeof OpenArtifactId.Type): TurnItemId {
  return TurnItemId.make(`${ARTIFACT_REFERENCE_PREFIX}${id}`);
}

export const BOTTEGA_OPEN_ARTIFACT_TOOLS = {
  artifact: "bottega_open_artifact",
  data: "bottega_open_artifact_data",
  comments: "bottega_open_artifact_comments",
} as const;

export const BOTTEGA_SPACE_FOLDERS_TOOLS = {
  folders: "bottega_space_folders",
} as const;

export const UI_REVIEW_ROUTE_PREFIX = "/api/ui-reviews";
export const UI_REVIEW_GRANT_TTL_MS = 24 * 60 * 60 * 1_000;

export const BOTTEGA_UI_REVIEW_TOOLS = {
  build: "bottega_ui_review_build",
} as const;

export const UiReviewTheme = Schema.Literals(["light", "dark"]);
export type UiReviewTheme = typeof UiReviewTheme.Type;

export const UiReviewBuildInput = Schema.Struct({
  inputPath: TrimmedNonEmptyString.check(Schema.isMaxLength(1_024)),
  outputDir: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(1_024))),
  spineGap: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 60, maximum: 800 }))),
  maxBranchCols: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 }))),
});
export type UiReviewBuildInput = typeof UiReviewBuildInput.Type;

export const UiReviewBuildResult = Schema.Struct({
  id: Schema.String,
  outputDir: Schema.String,
  indexPath: Schema.String,
  journeyPath: Schema.optionalKey(Schema.String),
  relativeUrl: Schema.String,
  previewUrl: Schema.optionalKey(Schema.String),
  screenshots: NonNegativeInt,
  themes: Schema.Array(UiReviewTheme),
  defaultTheme: UiReviewTheme,
  expiresAt: Schema.Int,
});
export type UiReviewBuildResult = typeof UiReviewBuildResult.Type;

export const AppFileId = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}\.[a-z0-9]{1,12}$/));
export const SqlValue = Schema.Union([Schema.String, Schema.Finite, Schema.Null, Schema.Boolean]);
export const ProjectDbStorageType = Schema.Literals(["null", "integer", "real", "text", "blob"]);
export type ProjectDbStorageType = typeof ProjectDbStorageType.Type;
export const ProjectBaseSelection = Schema.Struct({
  tableId: BaseViewScope.fields.tableId,
  query: BaseViewScope.fields.query,
  records: BaseViewScope.fields.records,
});
export type ProjectBaseSelection = typeof ProjectBaseSelection.Type;

export const ProjectDbQueryOptions = Schema.Struct({
  sql: Schema.String,
  params: Schema.optionalKey(Schema.Array(SqlValue)),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 }))),
  offset: Schema.optionalKey(NonNegativeInt),
  withTableVersion: Schema.optionalKey(Schema.String),
  withRecordIdentity: Schema.optionalKey(Schema.String),
});
export const ProjectDbQueryInput = Schema.Struct({
  projectId: ProjectId,
  withRecord: Schema.optionalKey(Schema.Boolean),
  withBaseRecords: Schema.optionalKey(Schema.Boolean),
  ...ProjectDbQueryOptions.fields,
});
export type ProjectDbQueryInput = typeof ProjectDbQueryInput.Type;

export const BaseRecordRef = Schema.Struct({
  table: Schema.String,
  tableId: Schema.optionalKey(Schema.String),
  key: Schema.Array(
    Schema.Struct({
      column: Schema.String,
      storage: Schema.Literals(["integer", "real", "text", "blob"]),
      value: Schema.Union([Schema.String, Schema.Finite]),
    }),
  ),
  recordRevision: Schema.optionalKey(Schema.String),
});
export type BaseRecordRef = typeof BaseRecordRef.Type;
export const ProjectDbQueryResult = Schema.Struct({
  record: Schema.optionalKey(BaseRecordRef),
  rows: Schema.Array(Schema.Record(Schema.String, SqlValue)),
  hasMore: Schema.Boolean,
  tableVersion: Schema.optionalKey(Schema.String),
  recordIdentity: Schema.optionalKey(
    Schema.Struct({
      tableId: Schema.String,
      tableEpoch: NonNegativeInt,
      rowRevisions: Schema.Array(Schema.String),
      records: Schema.optionalKey(Schema.Array(BaseRecordKey)),
    }),
  ),
});
export type ProjectDbQueryResult = typeof ProjectDbQueryResult.Type;

export const ProjectDbChangeSource = Schema.Literals(["agent", "app", "user"]);
export const ProjectDbExecOptions = Schema.Struct({
  sql: Schema.String,
  expectedChanges: Schema.optionalKey(NonNegativeInt),
  params: Schema.optionalKey(Schema.Array(SqlValue)),
  guard: Schema.optionalKey(
    Schema.Union([
      Schema.Struct({
        kind: Schema.Literal("delete"),
        table: Schema.String,
        version: Schema.String,
      }),
      Schema.Struct({ kind: Schema.Literal("insert"), table: Schema.String }),
      Schema.Struct({ kind: Schema.Literal("insertBatch"), table: Schema.String }),
    ]),
  ),
});
export const ProjectDbExecInput = Schema.Struct({
  projectId: ProjectId,
  withRecord: Schema.optionalKey(Schema.Boolean),
  ...ProjectDbExecOptions.fields,
  source: ProjectDbChangeSource,
});
export type ProjectDbExecInput = typeof ProjectDbExecInput.Type;

export const ProjectDbExecResult = Schema.Struct({
  record: Schema.optionalKey(BaseRecordRef),
  changes: NonNegativeInt,
  lastInsertRowid: Schema.Union([
    Schema.Int,
    Schema.String.check(Schema.isPattern(/^-?[1-9][0-9]{15,18}$/)),
  ]),
  rejected: Schema.optionalKey(Schema.Literals(["table_changed", "missing_primary_key"])),
});
export type ProjectDbExecResult = typeof ProjectDbExecResult.Type;

export const ProjectDbUpdateRowColumn = Schema.Struct({
  column: NonBlankString,
  expected: Schema.Struct({
    storage: ProjectDbStorageType,
    value: SqlValue,
  }),
  next: Schema.Struct({
    storage: Schema.optionalKey(ProjectDbStorageType),
    value: SqlValue,
  }),
  kind: Schema.optionalKey(Schema.Literals(["attachment", "non_attachment"])),
});
export type ProjectDbUpdateRowColumn = typeof ProjectDbUpdateRowColumn.Type;

export const ProjectDbUpdateRowOptions = Schema.Struct({
  table: NonBlankString,
  tableId: TrimmedNonEmptyString,
  key: BaseRecordRef.fields.key,
  recordRevision: Schema.String,
  columns: Schema.Array(ProjectDbUpdateRowColumn).check(Schema.isMinLength(1)),
});
export type ProjectDbUpdateRowOptions = typeof ProjectDbUpdateRowOptions.Type;

export const ProjectDbUpdateRowInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbUpdateRowOptions.fields,
  source: ProjectDbChangeSource,
});
export type ProjectDbUpdateRowInput = typeof ProjectDbUpdateRowInput.Type;

export const ProjectDbUpdateRowResult = Schema.Struct({
  status: Schema.Literals([
    "updated",
    "conflict",
    "row_not_found",
    "row_identity_changed",
    "field_type_changed",
    "trigger_conflict",
  ]),
  record: Schema.optionalKey(BaseRecordRef),
  committed: Schema.optionalKey(
    Schema.Struct({
      key: BaseRecordRef.fields.key,
      recordRevision: Schema.String,
      cells: Schema.Record(
        Schema.String,
        Schema.Struct({
          storage: ProjectDbStorageType,
          value: SqlValue,
        }),
      ),
    }),
  ),
});
export type ProjectDbUpdateRowResult = typeof ProjectDbUpdateRowResult.Type;

export const BaseAttachmentItem = Schema.Struct({
  id: AppFileId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  type: TrimmedNonEmptyString.check(Schema.isMaxLength(255)),
  size: NonNegativeInt,
});
export type BaseAttachmentItem = typeof BaseAttachmentItem.Type;

export const ProjectDbUpdateAttachmentsOptions = Schema.Struct({
  table: NonBlankString,
  tableId: TrimmedNonEmptyString,
  key: BaseRecordRef.fields.key,
  recordRevision: TrimmedNonEmptyString,
  column: NonBlankString,
  add: Schema.optionalKey(Schema.Array(BaseAttachmentItem)),
  remove: Schema.optionalKey(Schema.Array(AppFileId)),
  position: Schema.optionalKey(Schema.Literals(["prepend", "append"])),
  operationId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type ProjectDbUpdateAttachmentsOptions = typeof ProjectDbUpdateAttachmentsOptions.Type;

export const ProjectDbUpdateAttachmentsInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbUpdateAttachmentsOptions.fields,
  source: ProjectDbChangeSource,
});
export type ProjectDbUpdateAttachmentsInput = typeof ProjectDbUpdateAttachmentsInput.Type;

export const ProjectDbUpdateAttachmentsResult = Schema.Struct({
  status: Schema.Literals(["updated", "replayed"]),
  record: Schema.optionalKey(BaseRecordRef),
  attachments: Schema.optionalKey(Schema.Array(BaseAttachmentItem)),
  attachmentsAtApply: Schema.optionalKey(Schema.Array(BaseAttachmentItem)),
  appliedAt: IsoDateTime,
});
export type ProjectDbUpdateAttachmentsResult = typeof ProjectDbUpdateAttachmentsResult.Type;

export const ProjectDbVerifyAttachmentTargetOptions = Schema.Struct({
  table: NonBlankString,
  tableId: TrimmedNonEmptyString,
  key: BaseRecordRef.fields.key,
  recordRevision: TrimmedNonEmptyString,
  column: NonBlankString,
});
export type ProjectDbVerifyAttachmentTargetOptions =
  typeof ProjectDbVerifyAttachmentTargetOptions.Type;

export const ProjectDbVerifyAttachmentTargetInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbVerifyAttachmentTargetOptions.fields,
});
export type ProjectDbVerifyAttachmentTargetInput = typeof ProjectDbVerifyAttachmentTargetInput.Type;

export const ProjectDbVerifyAttachmentTargetResult = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    record: BaseRecordRef,
    column: NonBlankString,
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    code: Schema.Literals([
      "invalid_request",
      "row_not_found",
      "row_identity_uncertain",
      "field_type_changed",
    ]),
    message: Schema.String,
  }),
]);
export type ProjectDbVerifyAttachmentTargetResult =
  typeof ProjectDbVerifyAttachmentTargetResult.Type;

export const BasePendingWritebackState = Schema.Literals([
  "armed",
  "bound",
  "executing",
  "completed",
  "cancelled",
  "failed",
  "expired",
]);
export type BasePendingWritebackState = typeof BasePendingWritebackState.Type;

export const BaseUpdateAttachmentsOnGeneratedImage = Schema.Struct({
  name: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(255))),
  requestId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
});
export type BaseUpdateAttachmentsOnGeneratedImage =
  typeof BaseUpdateAttachmentsOnGeneratedImage.Type;

export const BaseUpdateAttachmentsToolOptions = Schema.Struct({
  ...ProjectDbUpdateAttachmentsOptions.fields,
  onGeneratedImage: Schema.optionalKey(BaseUpdateAttachmentsOnGeneratedImage),
});
export type BaseUpdateAttachmentsToolOptions = typeof BaseUpdateAttachmentsToolOptions.Type;

export const BasePendingWritebackResult = Schema.Struct({
  status: BasePendingWritebackState,
  jobId: TrimmedNonEmptyString,
  operationId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  requestId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  lastError: Schema.optionalKey(Schema.String),
  replayed: Schema.optionalKey(Schema.Boolean),
});
export type BasePendingWritebackResult = typeof BasePendingWritebackResult.Type;

export const BaseColumnKind = Schema.Literals([
  "text",
  "number",
  "checkbox",
  "date",
  "select",
  "multiselect",
  "url",
  "file",
  "attachment",
  "location",
]);
export type BaseColumnKind = typeof BaseColumnKind.Type;

export const BaseFieldSelectOption = Schema.Struct({
  value: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  color: Schema.optionalKey(TrimmedNonEmptyString),
});
export type BaseFieldSelectOption = typeof BaseFieldSelectOption.Type;

export const ProjectDbTableField = Schema.Struct({
  column: TrimmedNonEmptyString,
  label: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(120))),
  kind: Schema.optionalKey(BaseColumnKind),
  options: Schema.optionalKey(Schema.Array(BaseFieldSelectOption)),
  hidden: Schema.optionalKey(Schema.Boolean),
});
export type ProjectDbTableField = typeof ProjectDbTableField.Type;

export const ProjectDbTableInfo = Schema.Struct({
  name: TrimmedNonEmptyString,
  description: TrimmedNonEmptyString,
  groupLabel: Schema.optionalKey(TrimmedNonEmptyString),
  fields: Schema.optionalKey(Schema.Array(ProjectDbTableField)),
});
export type ProjectDbTableInfo = typeof ProjectDbTableInfo.Type;

const MigrationSource = Schema.Union([
  Schema.Literals(["agent", "user"]),
  Schema.String.check(Schema.isPattern(/^app:(?:bottega\.)?[a-z][a-z0-9-]{1,39}$/)),
]);
export const ProjectDbMigrationMetadata = Schema.Struct({
  source: MigrationSource,
  tables: Schema.optionalKey(Schema.Array(ProjectDbTableInfo)),
  threadId: Schema.optionalKey(ThreadId),
});
export type ProjectDbMigrationMetadata = typeof ProjectDbMigrationMetadata.Type;

export const ProjectDbMigrateOptions = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,40}$/)),
  sql: Schema.String,
  tables: ProjectDbMigrationMetadata.fields.tables,
});

export const ProjectDbMigrateInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbMigrateOptions.fields,
  source: MigrationSource,
});
export type ProjectDbMigrateInput = typeof ProjectDbMigrateInput.Type;

export const ProjectDbMigrateResult = Schema.Struct({ id: NonNegativeInt });
export type ProjectDbMigrateResult = typeof ProjectDbMigrateResult.Type;

export const ProjectDbTablesInput = Schema.Struct({ projectId: ProjectId });
export type ProjectDbTablesInput = typeof ProjectDbTablesInput.Type;

const ColumnInfo = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  notNull: Schema.Boolean,
  primaryKey: Schema.Boolean,
  rowIdAlias: Schema.optionalKey(Schema.Boolean),
  hasDefault: Schema.optionalKey(Schema.Boolean),
  generated: Schema.optionalKey(Schema.Boolean),
});
export const ProjectDbTablesResult = Schema.Array(
  Schema.Struct({
    name: Schema.String,
    tableId: Schema.optionalKey(Schema.String),
    description: Schema.String,
    groupLabel: Schema.optionalKey(Schema.String),
    columns: Schema.Array(ColumnInfo),
    rowCount: NonNegativeInt,
    strict: Schema.optionalKey(Schema.Boolean),
    hidden: Schema.optionalKey(Schema.Boolean),
  }),
);
export type ProjectDbTablesResult = typeof ProjectDbTablesResult.Type;

export const ProjectDbTransactionInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbTransactionOptions.fields,
  source: ProjectDbChangeSource,
});
export type ProjectDbTransactionInput = typeof ProjectDbTransactionInput.Type;

export const ProjectDbSetTableVisibilityInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbTableVisibilityOptions.fields,
});
export type ProjectDbSetTableVisibilityInput = typeof ProjectDbSetTableVisibilityInput.Type;

export const ProjectDbGetMetadataInput = Schema.Struct({
  projectId: ProjectId,
});
export type ProjectDbGetMetadataInput = typeof ProjectDbGetMetadataInput.Type;

export const ProjectDbPreviewRetentionInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbPreviewRetentionOptions.fields,
});
export type ProjectDbPreviewRetentionInput = typeof ProjectDbPreviewRetentionInput.Type;

export const ProjectDbApplyRetentionInput = Schema.Struct({
  projectId: ProjectId,
  ...ProjectDbApplyRetentionOptions.fields,
  source: ProjectDbChangeSource,
});
export type ProjectDbApplyRetentionInput = typeof ProjectDbApplyRetentionInput.Type;

export const AppDataQueryInput = Schema.Struct({
  dataId: AppDataId,
  withRecord: Schema.optionalKey(Schema.Boolean),
  ...ProjectDbQueryOptions.fields,
});
export type AppDataQueryInput = typeof AppDataQueryInput.Type;

export const AppDataExecInput = Schema.Struct({
  dataId: AppDataId,
  withRecord: Schema.optionalKey(Schema.Boolean),
  ...ProjectDbExecOptions.fields,
  source: ProjectDbChangeSource,
});
export type AppDataExecInput = typeof AppDataExecInput.Type;

export const AppDataTransactionInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbTransactionOptions.fields,
  source: ProjectDbChangeSource,
});
export type AppDataTransactionInput = typeof AppDataTransactionInput.Type;

export const AppDataUpdateRowInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbUpdateRowOptions.fields,
  source: ProjectDbChangeSource,
});
export type AppDataUpdateRowInput = typeof AppDataUpdateRowInput.Type;

export const AppDataMigrateInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbMigrateOptions.fields,
  source: MigrationSource,
});
export type AppDataMigrateInput = typeof AppDataMigrateInput.Type;

export const AppDataTablesInput = Schema.Struct({
  dataId: AppDataId,
});
export type AppDataTablesInput = typeof AppDataTablesInput.Type;

export const AppDataSetTableVisibilityInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbTableVisibilityOptions.fields,
});
export type AppDataSetTableVisibilityInput = typeof AppDataSetTableVisibilityInput.Type;

export const AppDataGetMetadataInput = Schema.Struct({
  dataId: AppDataId,
});
export type AppDataGetMetadataInput = typeof AppDataGetMetadataInput.Type;

export const AppDataPreviewRetentionInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbPreviewRetentionOptions.fields,
});
export type AppDataPreviewRetentionInput = typeof AppDataPreviewRetentionInput.Type;

export const AppDataApplyRetentionInput = Schema.Struct({
  dataId: AppDataId,
  ...ProjectDbApplyRetentionOptions.fields,
  source: ProjectDbChangeSource,
});
export type AppDataApplyRetentionInput = typeof AppDataApplyRetentionInput.Type;

export const AppDataSubscribeInput = Schema.Struct({
  dataId: AppDataId,
  tables: Schema.Array(Schema.String),
});
export type AppDataSubscribeInput = typeof AppDataSubscribeInput.Type;

export const AppDataChanged = Schema.Struct({
  dataId: AppDataId,
  tables: Schema.Array(Schema.String),
  schemaChanged: Schema.Boolean,
  deleted: Schema.optionalKey(Schema.Boolean),
  revision: Schema.optionalKey(NonNegativeInt),
  source: ProjectDbChangeSource,
  at: IsoDateTime,
});
export type AppDataChanged = typeof AppDataChanged.Type;

export const ProjectDbSubscribeInput = Schema.Struct({
  projectId: ProjectId,
  tables: Schema.Array(Schema.String),
});
export type ProjectDbSubscribeInput = typeof ProjectDbSubscribeInput.Type;

export const ProjectDbChanged = Schema.Struct({
  projectId: ProjectId,
  tables: Schema.Array(Schema.String),
  schemaChanged: Schema.Boolean,
  source: ProjectDbChangeSource,
  at: IsoDateTime,
});
export type ProjectDbChanged = typeof ProjectDbChanged.Type;

const ProjectDbErrorCode = Schema.Literals([
  "base_upgrade_required",
  "base_cursor_invalid",
  "invalid_request",
  "sql_not_allowed",
  "multiple_statements",
  "reserved_table",
  "db_error",
  "migration_failed",
  "migration_modified",
  "conflict",
  "day_changed",
  "quota_exceeded",
  "data_deleted",
  "row_not_found",
  "row_identity_uncertain",
  "field_type_changed",
]);
export type ProjectDbErrorCode = typeof ProjectDbErrorCode.Type;

export class ProjectDbError extends Schema.TaggedError<ProjectDbError>()("ProjectDbError", {
  code: ProjectDbErrorCode,
  message: Schema.String,
}) {}

export { BOTTEGA_BASE_APP_ID } from "./baseRoutes.ts";
export const APP_RUNTIME_VERSION = "1";
export const APP_FILE_LIMIT = 25 * 1024 * 1024;
export const APP_AGENT_FILE_LIMIT = 50 * 1024 * 1024;
export const APP_ASSET_ROUTE_PREFIX = "/api/apps";
export const APP_FILE_ROUTE_PREFIX = "/api/app-files";
export const APP_ASSET_GRANT_TTL_MS = 60 * 60 * 1_000;
export const AppId = Schema.String.check(Schema.isPattern(/^(?:bottega\.)?[a-z][a-z0-9-]{1,39}$/));
export const AppRelativePath = Schema.String.check(
  Schema.isMaxLength(512),
  Schema.isPattern(/^(?:[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_. -]*$/),
);
const bounded = (minimum: number, maximum: number) =>
  Schema.String.check(Schema.isMinLength(minimum), Schema.isMaxLength(maximum));

const AppFunctionJsonSchema = Schema.StructWithRest(
  Schema.Struct({ type: Schema.Literal("object") }),
  [Schema.Record(Schema.String, Schema.Json)],
);
const AppFunction = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/)),
  description: TrimmedNonEmptyString,
  prompt: bounded(1, 4_000),
  input: AppFunctionJsonSchema,
  output: AppFunctionJsonSchema,
  access: Schema.optionalKey(Schema.Literals(["none", "read-project"])),
});

const AppNetworkOrigin = bounded(1, 512).check(
  Schema.makeFilter(
    (value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.origin === value;
      } catch {
        return false;
      }
    },
    { expected: "an HTTPS origin" },
  ),
);

export const AppSupportedClients = Schema.Array(AppClientSurface).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(3),
  Schema.makeFilter((clients) => clients.length === new Set(clients).size, {
    expected: "distinct App clients",
  }),
);
export type AppSupportedClients = typeof AppSupportedClients.Type;

export function appDirectoryContains(parent: string, path: string) {
  return parent === "." || parent === path || path.startsWith(parent + "/");
}
const AppDirectory = bounded(1, 512).check(
  Schema.makeFilter((path) => validAppPath(path, true), {
    expected: "a relative project directory or root",
  }),
);
export const AppProjectFiles = Schema.Struct({
  read: Schema.Array(AppDirectory).check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  write: Schema.optionalKey(Schema.Array(AppDirectory).check(Schema.isMaxLength(128))),
}).check(
  Schema.makeFilter(
    ({ read, write }) =>
      !write || write.every((path) => read.some((root) => appDirectoryContains(root, path))),
    { expected: "write directories covered by read access" },
  ),
);

export type AppProjectFiles = typeof AppProjectFiles.Type;
export function normalizeProjectManifest(manifest: AppManifest): AppManifest {
  const files = manifest.projectFiles;
  if (!files) return manifest;
  // Validation must precede collapsing a root. A second, invalid path is never ignored.
  const normalize = (paths: readonly string[]) =>
    paths.includes(".") ? ["."] : [...new Set(paths)];
  return {
    ...manifest,
    projectFiles: {
      read: normalize(files.read),
      ...(files.write ? { write: normalize(files.write) } : {}),
    },
  };
}

export const AppBaseWritePermission = Schema.Struct({
  table: bounded(1, 128),
  fields: Schema.Array(bounded(1, 128)).check(Schema.isMinLength(1), Schema.isMaxLength(128)),
});
const AppPanelTab = Schema.Struct({
  title: bounded(1, 60),
  route: bounded(1, 2_000),
});
export const AppManifest = Schema.Struct({
  panel: Schema.optionalKey(
    Schema.Struct({
      initiallyOpen: Schema.optionalKey(Schema.Boolean),
      tabs: Schema.optionalKey(
        Schema.Array(AppPanelTab).check(
          Schema.isMaxLength(6),
          Schema.makeFilter((tabs) => new Set(tabs.map((tab) => tab.route)).size === tabs.length, {
            expected: "unique panel routes",
          }),
        ),
      ),
    }),
  ),
  baseWrites: Schema.optionalKey(
    Schema.Array(AppBaseWritePermission).check(Schema.isMaxLength(128)),
  ),
  supportedClients: Schema.optionalKey(AppSupportedClients),
  projectFiles: Schema.optionalKey(AppProjectFiles),
  version: Schema.Literal(1),
  id: AppId,
  name: bounded(1, 40),
  description: bounded(0, 200),
  icon: Schema.optionalKey(
    Schema.Union([
      Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/)),
      AppRelativePath.check(Schema.isPattern(/\.png$/)),
    ]),
  ),
  entry: AppRelativePath,
  tables: Schema.Array(Schema.String),
  agent: Schema.optionalKey(
    Schema.Struct({
      permissionMode: Schema.optionalKey(Schema.Literals(["supervised", "auto-accept-edits"])),
    }),
  ),
  ai: Schema.optionalKey(
    Schema.Struct({
      functions: Schema.Array(AppFunction).check(
        Schema.isMaxLength(20),
        Schema.makeFilter(
          (functions) => new Set(functions.map(({ name }) => name)).size === functions.length,
          { expected: "AI functions with unique names" },
        ),
      ),
    }),
  ),
  sdk: Schema.Literal(APP_RUNTIME_VERSION),
  network: Schema.optionalKey(Schema.Array(AppNetworkOrigin).check(Schema.isMaxLength(20))),
  browser: Schema.optionalKey(AppBrowserManifest),
});
export type AppManifest = typeof AppManifest.Type;

export const InstalledProjectPage = Schema.Struct({
  canWrite: Schema.Boolean,
  storage: Schema.Literals(["memory", "project"]),
  installationId: InstalledAppSummary.fields.installationId,
  snapshotId: InstalledAppSummary.fields.snapshotId,
  bindingId: TrimmedNonEmptyString,
  activationId: TrimmedNonEmptyString,
  projectId: ProjectId,
  manifest: AppManifest,
  entryUrl: Schema.String,
  desktopChannel: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(43), Schema.isMaxLength(43)),
  ),
  accessExpiresAt: Schema.Number,
});
export type InstalledProjectPage = typeof InstalledProjectPage.Type;
export const InstalledAppDetail = Schema.Struct({
  ...InstalledAppSummary.fields,
  manifest: AppManifest,
  entryUrl: Schema.String,
  fileUrlPrefix: Schema.String,
  desktopChannel: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(43), Schema.isMaxLength(43)),
  ),
  accessExpiresAt: Schema.Number,
  observeFingerprint: Schema.NullOr(Schema.String),
  snapshots: Schema.Array(InstalledAppSnapshotSummary),
});
export type InstalledAppDetail = typeof InstalledAppDetail.Type;

export const AppRef = Schema.Struct({ projectId: ProjectId, appId: AppId });
export type AppRef = typeof AppRef.Type;
// bottega: Bind a published App database call to its signed document mount.
export const AppDbDocument = Schema.Struct({
  ...AppRef.fields,
  snapshotId: TrimmedNonEmptyString,
  mount: TrimmedNonEmptyString,
});
export type AppDbDocument = typeof AppDbDocument.Type;
export const AppCreate = Schema.Struct({
  id: AppId.check(Schema.makeFilter((id) => !id.startsWith("bottega."))),
  name: AppManifest.fields.name,
  description: AppManifest.fields.description,
});
const AppSnapshotId = bounded(1, 128);
export const AppRestore = Schema.Struct({
  ...AppRef.fields,
  snapshotId: AppSnapshotId,
});
const AppEmbedOrigin = bounded(1, 512).check(
  Schema.makeFilter(
    (value) => {
      try {
        const url = new URL(value);
        return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
      } catch {
        return false;
      }
    },
    { expected: "an HTTP or HTTPS origin" },
  ),
);
export const AppGetInput = Schema.Struct({
  ...AppRef.fields,
  embedOrigin: Schema.optionalKey(AppEmbedOrigin),
  renewAssetMount: Schema.optionalKey(bounded(1, 2_000)),
});
export const BaseTableIndexEntry = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  pinned: Schema.Boolean,
  tableId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  createdAt: Schema.optionalKey(IsoDateTime),
  updatedAt: Schema.optionalKey(IsoDateTime),
  createdByThread: Schema.optionalKey(ThreadId),
});
export const ProjectDbCreateBlankTableInput = Schema.Struct({
  projectId: ProjectId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  description: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(400))),
  pinToSidebar: Schema.optionalKey(Schema.Boolean),
});
export type ProjectDbCreateBlankTableInput = typeof ProjectDbCreateBlankTableInput.Type;
export const ProjectDbCreateBlankTableResult = Schema.Struct({
  name: TrimmedNonEmptyString,
  route: Schema.String,
  pinned: Schema.Boolean,
});
export type ProjectDbCreateBlankTableResult = typeof ProjectDbCreateBlankTableResult.Type;
export const ProjectDbRenameTableInput = Schema.Struct({
  projectId: ProjectId,
  from: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  to: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
});
export type ProjectDbRenameTableInput = typeof ProjectDbRenameTableInput.Type;
export const ProjectDbRenameTableResult = Schema.Struct({
  name: TrimmedNonEmptyString,
  route: Schema.String,
});
export type ProjectDbRenameTableResult = typeof ProjectDbRenameTableResult.Type;
export const ProjectDbTrashTableInput = Schema.Struct({
  projectId: ProjectId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
});
export type ProjectDbTrashTableInput = typeof ProjectDbTrashTableInput.Type;
export const ProjectDbTrashTableResult = Schema.Struct({
  trashId: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  wasPinned: Schema.Boolean,
});
export type ProjectDbTrashTableResult = typeof ProjectDbTrashTableResult.Type;
export const ProjectDbRestoreTableInput = Schema.Struct({
  projectId: ProjectId,
  trashId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type ProjectDbRestoreTableInput = typeof ProjectDbRestoreTableInput.Type;
export const ProjectDbRestoreTableResult = Schema.Struct({
  name: TrimmedNonEmptyString,
  route: Schema.String,
  pinned: Schema.Boolean,
});
export type ProjectDbRestoreTableResult = typeof ProjectDbRestoreTableResult.Type;
export const AppMigrationWarningInput = Schema.Struct({
  projectId: ProjectId,
  table: bounded(1, 512),
  column: Schema.optionalKey(bounded(1, 512)),
});
export const AppListInput = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  baseCatalog: Schema.optionalKey(Schema.Boolean),
});
export const AppPinInput = Schema.Struct({
  ...AppRef.fields,
  pinned: Schema.Boolean,
  route: Schema.optionalKey(bounded(1, 2_000)),
});
export {
  BASE_TABLE_LIST_ROUTE,
  baseTableFromRoute,
  baseTableRoute,
  maxBaseRouteLength,
  type BaseChromeCapabilities,
  type BaseDock,
  type BaseDockAction,
  type BaseDockActionId,
  type BaseDockItem,
  type BaseHeader,
  type BaseHeaderInsets,
  type BaseMenu,
  type BaseMenuAction,
  type BasePinState,
  type BaseSearchCommand,
  type BaseSearchResultItem,
  type BaseSearchState,
} from "./baseRoutes.ts";
export const BaseHeaderPayload = Schema.Struct({
  title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxBaseHeaderTextLength))),
  subtitle: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxBaseHeaderTextLength))),
  narrow: Schema.optionalKey(Schema.Boolean),
  hasOverlay: Schema.optionalKey(Schema.Boolean),
  supportsNativeSearch: Schema.optionalKey(Schema.Boolean),
  supportsNativeMenu: Schema.optionalKey(Schema.Boolean),
});
export const BaseMenuPayload = Schema.Union([
  Schema.Struct({ mode: Schema.Literal("hidden") }),
  Schema.Struct({
    mode: Schema.Literal("table"),
    tableName: Schema.String.check(Schema.isMaxLength(maxBaseTableNameLength)),
    description: Schema.optionalKey(
      Schema.String.check(Schema.isMaxLength(maxBaseMenuDescriptionLength)),
    ),
    canSwitchTable: Schema.optionalKey(Schema.Boolean),
    canWrite: Schema.Boolean,
    writable: Schema.Boolean,
    exporting: Schema.optionalKey(Schema.Boolean),
  }),
]);
export const BaseSearchResultItemPayload = Schema.Struct({
  id: Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength)),
  title: Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength)),
  subtitle: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength))),
  meta: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength))),
});
export const BaseSearchStatePayload = Schema.Struct({
  requestId: NonNegativeInt,
  tableName: Schema.String.check(Schema.isMaxLength(maxBaseTableNameLength)),
  query: Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength)),
  offset: NonNegativeInt,
  items: Schema.Array(BaseSearchResultItemPayload).check(Schema.isMaxLength(maxBaseSearchItems)),
  hasMore: Schema.Boolean,
  filtered: Schema.optionalKey(Schema.Boolean),
  canAdd: Schema.optionalKey(Schema.Boolean),
  error: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxBaseSearchTextLength))),
});
export const BaseDockActionIdPayload = Schema.Literals([
  "group",
  "sort",
  "find",
  "filter",
  "fields",
  "select",
]);
export const BaseDockItemPayload = Schema.Struct({
  id: BaseDockActionIdPayload,
  active: Schema.optionalKey(Schema.Boolean),
  disabled: Schema.optionalKey(Schema.Boolean),
  count: Schema.optionalKey(NonNegativeInt),
});
export const BaseDockPayload = Schema.Union([
  Schema.Struct({ mode: Schema.Literal("hidden") }),
  Schema.Struct({
    mode: Schema.Literal("actions"),
    items: Schema.Array(BaseDockItemPayload).check(Schema.isMaxLength(8)),
    canAdd: Schema.Boolean,
  }),
  Schema.Struct({
    mode: Schema.Literal("selection"),
    count: NonNegativeInt,
  }),
]);
export const AppSummary = Schema.Struct({
  hasProjectFiles: Schema.optionalKey(Schema.Boolean),
  supportedClients: Schema.optionalKey(AppSupportedClients),
  ...AppRef.fields,
  projectName: Schema.String,
  name: Schema.String,
  description: Schema.String,
  icon: Schema.String,
  pinned: Schema.Boolean,
  builtIn: Schema.Boolean,
  baseTablePins: Schema.optionalKey(Schema.Array(Schema.String)),
  baseTablePinIds: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  baseTables: Schema.optionalKey(Schema.Array(BaseTableIndexEntry)),
});
export type AppSummary = typeof AppSummary.Type;
export const AppDetail = Schema.Struct({
  ...AppSummary.fields,
  activationId: Schema.optionalKey(Schema.String),
  manifest: AppManifest,
  entryUrl: Schema.String,
  fileUrlPrefix: Schema.String,
  desktopChannel: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(43), Schema.isMaxLength(43)),
  ),
  accessExpiresAt: Schema.Int,
  snapshotId: Schema.String,
  version: NonNegativeInt,
  runtimeVersion: Schema.String,
});
export type AppDetail = typeof AppDetail.Type;
export const AppVersion = Schema.Struct({
  version: NonNegativeInt,
  snapshotId: AppSnapshotId,
  publishedAt: IsoDateTime,
  sourceThreadId: Schema.NullOr(ThreadId),
  current: Schema.Boolean,
});
export type AppVersion = typeof AppVersion.Type;
export const AppPublished = Schema.Struct({ version: NonNegativeInt });
export const AppToolPublished = Schema.Struct({
  ...AppRef.fields,
  ...AppPublished.fields,
  url: Schema.String,
  previousSnapshotId: Schema.NullOr(AppSnapshotId),
});
export const AppCheckStep = Schema.Union([
  Schema.Struct({ do: Schema.Literal("click"), selector: bounded(1, 500) }),
  Schema.Struct({ do: Schema.Literal("fill"), selector: bounded(1, 500), value: bounded(0, 4000) }),
  Schema.Struct({ do: Schema.Literal("press"), key: bounded(1, 64) }),
  Schema.Struct({
    do: Schema.Literal("expect"),
    selector: bounded(1, 500),
    text: Schema.optionalKey(bounded(0, 1000)),
    count: Schema.optionalKey(NonNegativeInt),
  }),
]);
export type AppCheckStep = typeof AppCheckStep.Type;
export const AppCheckShot = Schema.Struct({
  state: Schema.Literals(["empty", "populated", "after-steps"]),
  mimeType: Schema.Literal("image/png"),
  data: Schema.String,
});
export const AppCheckResult = Schema.Struct({
  ok: Schema.Boolean,
  findings: Schema.Array(
    Schema.Struct({
      level: Schema.Literals(["error", "warning"]),
      message: Schema.String,
      file: Schema.optionalKey(Schema.String),
    }),
  ),
  shots: Schema.Array(AppCheckShot),
});
export type AppCheckResult = typeof AppCheckResult.Type;
export const BottegaAppAiDrivers: ReadonlySet<string> = new Set([
  "claudeAgent",
  "codex",
  "opencode",
  "cursor",
  "pi",
  "grok",
  "antigravity",
]);
export const AppAiDocument = Schema.Struct({ ref: ProjectFileRef, version: ProjectFileVersion });
export type AppAiDocument = typeof AppAiDocument.Type;
export const AppAiTarget = Schema.Union([AppAiDocument, AppRef]);
export type AppAiTarget = typeof AppAiTarget.Type;
export const AppAiExpected = Schema.Struct({
  instanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
  selectionRevision: TrimmedNonEmptyString,
});
export type AppAiExpected = typeof AppAiExpected.Type;
export const AppAiCall = Schema.Struct({
  ...AppAiDocument.fields,
  expectedSelection: AppAiExpected,
  name: AppFunction.fields.name,
  input: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
});
export const AppAiStop = Schema.Struct({
  status: Schema.Literals([
    "selection_changed",
    "agent_unavailable",
    "stale_snapshot",
    "stale_grant",
    "permission_denied",
  ]),
});
export type AppAiStop = typeof AppAiStop.Type;
export const AppAiResult = Schema.Union([Schema.Struct({ result: Schema.Json }), AppAiStop]);
export type AppAiResult = typeof AppAiResult.Type;
export const AppAiSettings = Schema.Struct({ aiModelSelection: Schema.NullOr(ModelSelection) });
export const AppAiSettingsInput = Schema.Union([
  Schema.Struct({ ...AppAiDocument.fields, settings: AppAiSettings }),
  Schema.Struct({ ...AppRef.fields, settings: AppAiSettings }),
]);
export const AppAiChoices = Schema.Array(
  Schema.Struct({
    instanceId: ProviderInstanceId,
    model: Schema.String,
    descriptors: Schema.Array(ProviderOptionDescriptor),
  }),
);
export type AppAiChoices = typeof AppAiChoices.Type;
export const AppAiSelection = Schema.Struct({
  access: Schema.Literals(["none", "read-project"]),
  provider: Schema.String,
  account: Schema.String,
  reason: Schema.Literals(["explicit", "default", "api_fallback"]),
  expectedSelection: AppAiExpected,
  configuration: Schema.String,
});
export type AppAiSelection = typeof AppAiSelection.Type;
export const AppAiSelections = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("ok"),
    selections: Schema.Array(AppAiSelection),
    choices: AppAiChoices,
    ...AppAiSettings.fields,
  }),
  AppAiStop,
]);
export type AppAiSelections = typeof AppAiSelections.Type;
export const AppAiLogEntry = Schema.Struct({
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  id: NonNegativeInt,
  name: Schema.String,
  at: IsoDateTime,
  durationMs: NonNegativeInt,
  status: Schema.String,
  instanceId: ProviderInstanceId,
  model: Schema.String,
});
export const AppAgentTarget = Schema.Struct({
  ...AppRef.fields,
  document: Schema.optionalKey(AppAiDocument),
});
export const AppAgentRun = Schema.Struct({
  ...AppAgentTarget.fields,
  ...approvedAiFields,
  prompt: TrimmedNonEmptyString.check(Schema.isMaxLength(100_000)),
  title: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(160))),
});
export const AppAgentStarted = Schema.Struct({ threadId: ThreadId });
export const AppThreadOrigin = Schema.Struct({
  sourceKey: Schema.optionalKey(TrimmedNonEmptyString),
  kind: Schema.Literal("app"),
  appId: AppId,
  baseTable: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maxBaseTableNameLength)),
  ),
  baseTableId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
});
export type AppThreadOrigin = typeof AppThreadOrigin.Type;
export const AppChanged = Schema.Struct({
  projectId: Schema.optionalKey(ProjectId),
  appId: Schema.optionalKey(AppId),
  reason: Schema.Literals(["registry", "errors", "permissions", "settings"]),
});
export type AppChanged = typeof AppChanged.Type;

export const AppFilePutInput = Schema.Struct({
  projectId: ProjectId,
  name: bounded(1, 255),
  bytes: Schema.String.check(Schema.isMaxLength(Math.ceil(APP_FILE_LIMIT / 3) * 4)),
});
export const AppFile = Schema.Struct({
  id: AppFileId,
  url: Schema.String,
  type: Schema.optionalKey(Schema.String),
  size: Schema.optionalKey(NonNegativeInt),
});
export type AppFile = typeof AppFile.Type;

export const AppAccess = Schema.Struct({
  entryUrl: Schema.String,
  fileUrlPrefix: Schema.String,
  expiresAt: Schema.Finite,
});
export type AppAccess = typeof AppAccess.Type;

export const AppAttachmentDownloadStatus = Schema.Literals([
  "started",
  "dismissed",
  "cancelled",
  "unauthorized",
  "not_found",
  "unavailable",
  "failed",
]);
export type AppAttachmentDownloadStatus = typeof AppAttachmentDownloadStatus.Type;

export const AppAttachmentDownloadInput = Schema.Struct({
  id: AppFileId,
  name: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1_024))),
  mimeType: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(255))),
});
export type AppAttachmentDownloadInput = typeof AppAttachmentDownloadInput.Type;

export const AppAttachmentDownloadResult = Schema.Struct({
  status: AppAttachmentDownloadStatus,
});
export type AppAttachmentDownloadResult = typeof AppAttachmentDownloadResult.Type;

export const AppOpenProjectFileStatus = Schema.Literals([
  "opened",
  "invalid_path",
  "outside_workspace",
  "not_found",
  "not_a_file",
  "unauthorized",
  "unavailable",
  "failed",
]);
export type AppOpenProjectFileStatus = typeof AppOpenProjectFileStatus.Type;

export const AppOpenProjectFileInput = Schema.Struct({
  path: Schema.String.check(Schema.isMaxLength(4_096)),
});
export type AppOpenProjectFileInput = typeof AppOpenProjectFileInput.Type;

export const AppOpenProjectFileResult = Schema.Struct({
  status: AppOpenProjectFileStatus,
});
export type AppOpenProjectFileResult = typeof AppOpenProjectFileResult.Type;

export const AppResolveProjectFileStatus = Schema.Literals([
  "ok",
  "invalid_path",
  "outside_workspace",
  "not_found",
  "not_a_file",
  "unauthorized",
  "unavailable",
]);
export type AppResolveProjectFileStatus = typeof AppResolveProjectFileStatus.Type;

export const AppResolveProjectFileInput = Schema.Struct({
  projectId: ProjectId,
  path: Schema.String.check(Schema.isMaxLength(4_096)),
});
export type AppResolveProjectFileInput = typeof AppResolveProjectFileInput.Type;

export const AppResolveProjectFileResult = Schema.Struct({
  status: AppResolveProjectFileStatus,
  relativePath: Schema.optionalKey(Schema.String),
});
export type AppResolveProjectFileResult = typeof AppResolveProjectFileResult.Type;

export const AppSearchProjectFilesInput = Schema.Struct({
  projectId: ProjectId,
  query: Schema.String.check(Schema.isMaxLength(256)),
  limit: Schema.optionalKey(PositiveInt.check(Schema.isLessThanOrEqualTo(50))),
});
export type AppSearchProjectFilesInput = typeof AppSearchProjectFilesInput.Type;

export const AppSearchProjectFileEntry = Schema.Struct({
  path: Schema.String,
  parentPath: Schema.optionalKey(Schema.String),
});
export type AppSearchProjectFileEntry = typeof AppSearchProjectFileEntry.Type;

export const AppSearchProjectFilesResult = Schema.Struct({
  entries: Schema.Array(AppSearchProjectFileEntry),
  truncated: Schema.Boolean,
});
export type AppSearchProjectFilesResult = typeof AppSearchProjectFilesResult.Type;

export const BottegaErrorCode = Schema.Union([
  ProjectDbErrorCode,
  AppBrowserErrorCode,
  Schema.Literals([
    "unsupported_client",
    "agent_unavailable",
    "consent_cancelled",
    "agent_timeout",
    "schema_mismatch",
    "too_large",
    "host_unavailable",
    "method_not_found",
  ]),
]);
export type BottegaErrorCode = typeof BottegaErrorCode.Type;
export class AppRuntimeError extends Schema.TaggedError<AppRuntimeError>()("AppRuntimeError", {
  code: BottegaErrorCode,
  message: Schema.String,
}) {}

export const AppErrorReport = Schema.Struct({
  kind: Schema.Literals(["exception", "rejection", "console", "sdk"]),
  message: bounded(0, 2000),
  stack: Schema.optionalKey(bounded(0, 4000)),
  call: Schema.optionalKey(
    Schema.Struct({
      method: bounded(1, 100),
      sql: Schema.optionalKey(bounded(0, 8000)),
      code: BottegaErrorCode,
    }),
  ),
  at: IsoDateTime,
});
export type AppErrorReport = typeof AppErrorReport.Type;
export const AppCallSummary = Schema.Struct({
  method: bounded(1, 100),
  sql: Schema.optionalKey(bounded(0, 8000)),
  success: Schema.Boolean,
  durationMs: NonNegativeInt,
});
export type AppCallSummary = typeof AppCallSummary.Type;
export const APP_RECENT_CALL_LIMIT = 20;
export const AppReportInput = Schema.Struct({
  ...AppRef.fields,
  version: Schema.optionalKey(NonNegativeInt),
  report: AppErrorReport,
  recentCalls: Schema.optionalKey(
    Schema.Array(AppCallSummary).check(Schema.isMaxLength(APP_RECENT_CALL_LIMIT)),
  ),
});
export const AppErrorsResult = Schema.Struct({
  errors: Schema.Array(AppErrorReport),
  recentCalls: Schema.Array(AppCallSummary),
});
export type AppErrorsResult = typeof AppErrorsResult.Type;

export function appFileUrl(projectId: ProjectId, id: string): string {
  return `${APP_FILE_ROUTE_PREFIX}/${encodeURIComponent(projectId)}/${id}`;
}

export const AndroidAvdDirectoryEnvVar = Schema.Literals([
  "ANDROID_AVD_HOME",
  "ANDROID_EMULATOR_HOME",
  "ANDROID_USER_HOME",
]);
export type AndroidAvdDirectoryEnvVar = typeof AndroidAvdDirectoryEnvVar.Type;

export const AndroidAvdDirectoryChoice = Schema.Struct({
  id: Schema.Literals(["default", "env"]),
  envVar: Schema.optionalKey(AndroidAvdDirectoryEnvVar),
  path: TrimmedNonEmptyString,
  exists: Schema.Boolean,
  avdCount: NonNegativeInt,
  error: Schema.optionalKey(Schema.Literals(["permission_denied"])),
});
export type AndroidAvdDirectoryChoice = typeof AndroidAvdDirectoryChoice.Type;

export const PreviewResolveArtifactInput = Schema.Struct({
  threadId: ThreadId,
  artifactItemId: TurnItemId,
  artifactThreadId: Schema.optionalKey(ThreadId),
});
export type PreviewResolveArtifactInput = typeof PreviewResolveArtifactInput.Type;

export const PreviewResolveArtifactResult = Schema.Struct({
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(PREVIEW_URL_MAX_LENGTH)),
});
export type PreviewResolveArtifactResult = typeof PreviewResolveArtifactResult.Type;

export const OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX = "/api/open-artifacts/thumbnail";

export const OpenArtifactThreadState = Schema.Literals(["active", "settled", "archived", "none"]);
export type OpenArtifactThreadState = typeof OpenArtifactThreadState.Type;

export const OpenArtifactSummary = Schema.Struct({
  id: OpenArtifactId,
  title: Schema.String,
  type: OpenArtifactTypeIdSchema,
  projectId: Schema.NullOr(ProjectId),
  projectName: Schema.NullOr(Schema.String),
  root: Schema.String,
  threadId: Schema.NullOr(ThreadId),
  threadState: OpenArtifactThreadState,
  threadTitle: Schema.NullOr(Schema.String),
  pinned: Schema.Boolean,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  openedAt: Schema.NullOr(IsoDateTime),
  contentAt: Schema.optionalKey(Schema.String),
  thumbnailUrl: Schema.NullOr(Schema.String),
});
export type OpenArtifactSummary = typeof OpenArtifactSummary.Type;

export const OpenArtifactListInput = Schema.Struct({
  type: Schema.optionalKey(OpenArtifactTypeIdSchema),
});
export type OpenArtifactListInput = typeof OpenArtifactListInput.Type;

export const OpenArtifactListResult = Schema.Struct({
  artifacts: Schema.Array(OpenArtifactSummary),
  mobilePreview: Schema.optionalKey(
    Schema.Struct({
      origin: Schema.String,
      desktop: Schema.optionalKey(Schema.Struct({ id: OpenArtifactId, openedAt: IsoDateTime })),
    }),
  ),
});
export type OpenArtifactListResult = typeof OpenArtifactListResult.Type;

const BOTTEGA_DESIGN_MODES = ["auto", "ui-journey", "options"] as const;
export const BottegaDesignMode = Schema.Literals(BOTTEGA_DESIGN_MODES);
export type BottegaDesignMode = typeof BottegaDesignMode.Type;

export const BOTTEGA_DESIGN_BUILTIN_STYLES = [
  "linear",
  "apple",
  "stripe",
  "claude",
  "notion",
  "airbnb",
] as const;
export const BottegaDesignBuiltinStyle = Schema.Literals(BOTTEGA_DESIGN_BUILTIN_STYLES);
export type BottegaDesignBuiltinStyle = typeof BottegaDesignBuiltinStyle.Type;

const BOTTEGA_DESIGN_STYLES = ["project", "none", ...BOTTEGA_DESIGN_BUILTIN_STYLES] as const;
export const BottegaDesignStyle = Schema.Literals(BOTTEGA_DESIGN_STYLES);
export type BottegaDesignStyle = typeof BottegaDesignStyle.Type;

export const BottegaDesignOptions = Schema.Struct({
  mode: Schema.optionalKey(BottegaDesignMode),
  style: Schema.optionalKey(BottegaDesignStyle),
  artifactId: Schema.optionalKey(OpenArtifactId),
  designSystemId: Schema.optionalKey(OpenArtifactId),
});
export type BottegaDesignOptions = typeof BottegaDesignOptions.Type;

export const SPACE_FOLDER_NAME_MAX_LENGTH = 80;
export const SPACE_FOLDER_DESCRIPTION_MAX_LENGTH = 200;

export const SpaceFolderId = Schema.String.check(
  Schema.isPattern(/^sfld_[A-Za-z0-9_-]{4,64}$/u),
).pipe(Schema.brand("SpaceFolderId"));
export type SpaceFolderId = typeof SpaceFolderId.Type;

export const SpaceFolderItemKind = Schema.Literals(["artifact", "base"]);
export type SpaceFolderItemKind = typeof SpaceFolderItemKind.Type;

export const SpaceFolderItemRef = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("artifact"),
    artifactId: OpenArtifactId,
  }),
  Schema.Struct({
    kind: Schema.Literal("base"),
    projectId: ProjectId,
    tableId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
    tableName: Schema.optionalKey(
      TrimmedNonEmptyString.check(Schema.isMaxLength(maxBaseTableNameLength)),
    ),
  }).check(
    Schema.makeFilter((ref) => ref.tableId !== undefined || ref.tableName !== undefined, {
      expected: "a Base tableId or tableName",
    }),
  ),
]);
export type SpaceFolderItemRef = typeof SpaceFolderItemRef.Type;

export const SpaceFolderSummary = Schema.Struct({
  id: SpaceFolderId,
  projectId: Schema.NullOr(ProjectId),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(SPACE_FOLDER_NAME_MAX_LENGTH)),
  description: Schema.NullOr(
    TrimmedString.check(Schema.isMaxLength(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH)),
  ),
  parentId: Schema.NullOr(SpaceFolderId),
  defaultDesignSystemId: Schema.NullOr(OpenArtifactId),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type SpaceFolderSummary = typeof SpaceFolderSummary.Type;

export const SpaceFolderItemMembership = Schema.Struct({
  kind: SpaceFolderItemKind,
  itemKey: TrimmedNonEmptyString,
  folderId: SpaceFolderId,
  movedAt: IsoDateTime,
});
export type SpaceFolderItemMembership = typeof SpaceFolderItemMembership.Type;

export function formatBaseSpaceFolderItemKey(projectId: ProjectId, tableId: string): string {
  return `${encodeURIComponent(projectId)}:${encodeURIComponent(tableId.trim())}`;
}

export function parseBaseSpaceFolderItemKey(
  itemKey: string,
): { readonly projectId: ProjectId; readonly tableId: string } | null {
  const separator = itemKey.indexOf(":");
  if (
    separator <= 0 ||
    separator === itemKey.length - 1 ||
    itemKey.indexOf(":", separator + 1) !== -1
  ) {
    return null;
  }
  let projectId: string;
  let tableId: string;
  try {
    projectId = decodeURIComponent(itemKey.slice(0, separator));
    tableId = decodeURIComponent(itemKey.slice(separator + 1));
  } catch {
    return null;
  }
  if (projectId.trim().length === 0 || tableId.trim().length === 0) return null;
  return {
    projectId: ProjectId.make(projectId),
    tableId,
  };
}

export const SpaceFolderCatalogSnapshot = Schema.Struct({
  folders: Schema.Array(SpaceFolderSummary),
  memberships: Schema.Array(SpaceFolderItemMembership),
});
export type SpaceFolderCatalogSnapshot = typeof SpaceFolderCatalogSnapshot.Type;

export const ResolvedDefaultDesignSystem = Schema.NullOr(
  Schema.Struct({
    artifactId: OpenArtifactId,
    source: Schema.Literals(["folder", "inherited"]),
    sourceFolderId: SpaceFolderId,
  }),
);
export type ResolvedDefaultDesignSystem = typeof ResolvedDefaultDesignSystem.Type;

export const SpaceFolderChanged = Schema.Struct({
  eventId: Schema.String,
  reason: Schema.Literals(["folders", "memberships", "default_design_system"]),
  folderId: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
});
export type SpaceFolderChanged = typeof SpaceFolderChanged.Type;

export const SpaceFolderCreateInput = Schema.Struct({
  projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(SPACE_FOLDER_NAME_MAX_LENGTH)),
  description: Schema.optionalKey(
    Schema.NullOr(TrimmedString.check(Schema.isMaxLength(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH))),
  ),
  parentId: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
  defaultDesignSystemId: Schema.optionalKey(Schema.NullOr(OpenArtifactId)),
});
export type SpaceFolderCreateInput = typeof SpaceFolderCreateInput.Type;

export const SpaceFolderUpdateInput = Schema.Struct({
  id: SpaceFolderId,
  name: Schema.optionalKey(
    TrimmedNonEmptyString.check(Schema.isMaxLength(SPACE_FOLDER_NAME_MAX_LENGTH)),
  ),
  description: Schema.optionalKey(
    Schema.NullOr(TrimmedString.check(Schema.isMaxLength(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH))),
  ),
  parentId: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
  defaultDesignSystemId: Schema.optionalKey(Schema.NullOr(OpenArtifactId)),
});
export type SpaceFolderUpdateInput = typeof SpaceFolderUpdateInput.Type;

export const SpaceFolderDeleteInput = Schema.Struct({
  id: SpaceFolderId,
});
export type SpaceFolderDeleteInput = typeof SpaceFolderDeleteInput.Type;

export const SpaceFolderDeleteResult = Schema.Struct({
  deletedId: SpaceFolderId,
  targetParentId: Schema.NullOr(SpaceFolderId),
  movedFolderCount: NonNegativeInt,
  movedItemCount: NonNegativeInt,
});
export type SpaceFolderDeleteResult = typeof SpaceFolderDeleteResult.Type;

export const SpaceFolderMoveItemsInput = Schema.Struct({
  items: Schema.Array(SpaceFolderItemRef).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  folderId: Schema.NullOr(SpaceFolderId),
});
export type SpaceFolderMoveItemsInput = typeof SpaceFolderMoveItemsInput.Type;

export const SpaceFolderMoveItemsResult = Schema.Struct({
  folderId: Schema.NullOr(SpaceFolderId),
  movedCount: NonNegativeInt,
});
export type SpaceFolderMoveItemsResult = typeof SpaceFolderMoveItemsResult.Type;

export const SpaceFolderResolveDefaultDesignSystemInput = Schema.Struct({
  folderId: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
});
export type SpaceFolderResolveDefaultDesignSystemInput =
  typeof SpaceFolderResolveDefaultDesignSystemInput.Type;

export class SpaceFolderError extends Schema.TaggedError<SpaceFolderError>()("SpaceFolderError", {
  code: Schema.Literals(["invalid_request", "not_found", "unavailable"]),
  message: Schema.String,
}) {}

export const OpenArtifactProjectDesignInput = Schema.Struct({
  projectId: ProjectId,
  worktreePath: Schema.optionalKey(
    Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(4_096))),
  ),
});
export type OpenArtifactProjectDesignInput = typeof OpenArtifactProjectDesignInput.Type;

export const OpenArtifactProjectDesignResult = Schema.Struct({
  hasDesignFile: Schema.Boolean,
});
export type OpenArtifactProjectDesignResult = typeof OpenArtifactProjectDesignResult.Type;

export const OpenArtifactCreateInput = Schema.Struct({
  type: OpenArtifactTypeIdSchema,
  title: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
  projectId: Schema.optionalKey(ProjectId),
  designOptions: Schema.optionalKey(BottegaDesignOptions),
  folderId: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
  designSystemId: Schema.optionalKey(Schema.NullOr(OpenArtifactId)),
});
export type OpenArtifactCreateInput = typeof OpenArtifactCreateInput.Type;

export const OpenArtifactUpdateInput = Schema.Struct({
  id: OpenArtifactId,
  title: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(200))),
  pinned: Schema.optionalKey(Schema.Boolean),
});
export type OpenArtifactUpdateInput = typeof OpenArtifactUpdateInput.Type;

export const OpenArtifactDeleteInput = Schema.Struct({
  id: OpenArtifactId,
});
export type OpenArtifactDeleteInput = typeof OpenArtifactDeleteInput.Type;

export const OpenArtifactDeleteResult = Schema.Struct({
  deleted: OpenArtifactId,
});
export type OpenArtifactDeleteResult = typeof OpenArtifactDeleteResult.Type;

export const OpenArtifactRestoreInput = Schema.Struct({
  id: OpenArtifactId,
});
export type OpenArtifactRestoreInput = typeof OpenArtifactRestoreInput.Type;

export const SpaceArtifactToolbarLabelsSchema = Schema.Struct({
  back: Schema.String.check(Schema.isMaxLength(80)),
  backAriaLabel: Schema.String.check(Schema.isMaxLength(120)),
  more: Schema.String.check(Schema.isMaxLength(300)),
  addToSidebar: Schema.String.check(Schema.isMaxLength(80)),
  removeFromSidebar: Schema.String.check(Schema.isMaxLength(80)),
  moveToFolder: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
  rename: Schema.String.check(Schema.isMaxLength(80)),
  delete: Schema.String.check(Schema.isMaxLength(80)),
  closeCard: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
});
export type SpaceArtifactToolbarLabels = typeof SpaceArtifactToolbarLabelsSchema.Type;

export const SpaceArtifactToolbarHeaderStageSchema = Schema.Literals(["full", "mid", "narrow"]);
export type SpaceArtifactToolbarHeaderStage = typeof SpaceArtifactToolbarHeaderStageSchema.Type;

export const SpaceArtifactToolbarConfigSchema = Schema.Struct({
  showBack: Schema.Boolean,
  showMore: Schema.Boolean,
  pinned: Schema.Boolean,
  insetLeft: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(600)),
  insetRight: Schema.Number.check(
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(600),
  ),
  toolbarHeight: Schema.optionalKey(
    Schema.NullOr(
      Schema.Number.check(Schema.isGreaterThanOrEqualTo(32), Schema.isLessThanOrEqualTo(80)),
    ),
  ),
  headerStage: Schema.optionalKey(SpaceArtifactToolbarHeaderStageSchema),
  cardFocused: Schema.optionalKey(Schema.Boolean),
  cardHeaderHovered: Schema.optionalKey(Schema.Boolean),
  cardHostHoverOnly: Schema.optionalKey(Schema.Boolean),
  labels: SpaceArtifactToolbarLabelsSchema,
});
export type SpaceArtifactToolbarConfig = typeof SpaceArtifactToolbarConfigSchema.Type;

export const SpaceArtifactToolbarActionSchema = Schema.Literals([
  "space_back",
  "space_toggle_pin",
  "space_move_to_folder",
  "space_rename",
  "space_delete",
  "card_close",
]);
export type SpaceArtifactToolbarAction = typeof SpaceArtifactToolbarActionSchema.Type;

export const OpenArtifactOpenInput = Schema.Struct({
  id: OpenArtifactId,
  runtime: Schema.optionalKey(PreviewRuntime),
  spaceToolbar: Schema.optionalKey(SpaceArtifactToolbarConfigSchema),
});
export type OpenArtifactOpenInput = typeof OpenArtifactOpenInput.Type;

export const OpenArtifactActivateInput = Schema.Struct({
  id: OpenArtifactId,
  tabId: PreviewTabId,
});
export type OpenArtifactActivateInput = typeof OpenArtifactActivateInput.Type;

export const OpenArtifactSetToolbarInput = Schema.Struct({
  id: OpenArtifactId,
  tabId: PreviewTabId,
  spaceToolbar: Schema.NullOr(SpaceArtifactToolbarConfigSchema),
  controlGeneration: Schema.optionalKey(Schema.Finite),
});
export type OpenArtifactSetToolbarInput = typeof OpenArtifactSetToolbarInput.Type;

export const OpenArtifactOpenResult = Schema.Struct({
  artifact: OpenArtifactSummary,
  preview: PreviewSessionSnapshot,
});
export type OpenArtifactOpenResult = typeof OpenArtifactOpenResult.Type;

export const OpenArtifactResolveChatInput = Schema.Struct({
  id: OpenArtifactId,
  mode: Schema.Literals(["new", "reopen", "feedback"]),
  ...approvedAiFields,
  feedbackThreadId: Schema.optionalKey(ThreadId),
  pendingRequestId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128))),
  projectId: Schema.optionalKey(ProjectId),
});
export type OpenArtifactResolveChatInput = typeof OpenArtifactResolveChatInput.Type;

export const OpenArtifactResolveChatResult = Schema.Struct({
  feedbackModel: Schema.optionalKey(ModelSelection),
  artifact: OpenArtifactSummary,
  threadId: ThreadId,
  projectId: ProjectId,
  feedbackRecipient: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/))),
  pendingFeedbackDelivered: Schema.optionalKey(Schema.Boolean),
  pendingDesignOptions: Schema.optionalKey(BottegaDesignOptions),
});
export type OpenArtifactResolveChatResult = typeof OpenArtifactResolveChatResult.Type;

export const OpenArtifactChanged = Schema.Struct({
  id: Schema.optionalKey(OpenArtifactId),
  eventId: Schema.optionalKey(Schema.String),
  reason: Schema.Literals([
    "library",
    "templates",
    "ask_agent",
    "comment_sent",
    "comment_needs_chat",
    "settled_send_blocked",
    "space_back",
    "space_toggle_pin",
    "space_move_to_folder",
    "space_rename",
    "space_delete",
    "card_close",
    "space_toolbar_ready",
    "space_toolbar_error",
  ]),
  threadId: Schema.optionalKey(Schema.NullOr(ThreadId)),
  threadState: Schema.optionalKey(OpenArtifactThreadState),
  threadTitle: Schema.optionalKey(Schema.NullOr(Schema.String)),
  pendingRequestId: Schema.optionalKey(Schema.String),
  tabId: Schema.optionalKey(PreviewTabId),
});
export type OpenArtifactChanged = typeof OpenArtifactChanged.Type;

export class OpenArtifactLibraryError extends Schema.TaggedError<OpenArtifactLibraryError>()(
  "OpenArtifactLibraryError",
  {
    code: Schema.Literals(["unavailable", "not_found", "invalid_request"]),
    message: Schema.String,
  },
) {}

export const DeviceInspectAndroidAvdDirectoryInput = Schema.Struct({
  /** Optional custom directory path to resolve, validate, and scan for AVDs. */
  path: Schema.optional(TrimmedString),
});
export type DeviceInspectAndroidAvdDirectoryInput =
  typeof DeviceInspectAndroidAvdDirectoryInput.Type;

export const DeviceInspectAndroidAvdDirectoryResult = Schema.Struct({
  /** Available preset choices: the inherited environment AVD directory (when set) and standard ~/.android/avd. */
  choices: Schema.Array(AndroidAvdDirectoryChoice),
  /** Whether an empty setting (`""`) inherits an environment variable instead of `~/.android/avd`. */
  emptyInheritsEnv: Schema.Boolean,
  /** Validation and AVD count for the requested custom `path`, when provided. */
  inspected: Schema.optionalKey(
    Schema.Struct({
      inputPath: Schema.String,
      resolvedPath: Schema.NullOr(Schema.String),
      exists: Schema.Boolean,
      isDirectory: Schema.Boolean,
      avdCount: NonNegativeInt,
      error: Schema.optionalKey(
        Schema.Literals([
          "not_absolute",
          "filesystem_root",
          "not_a_directory",
          "permission_denied",
        ]),
      ),
    }),
  ),
});
export type DeviceInspectAndroidAvdDirectoryResult =
  typeof DeviceInspectAndroidAvdDirectoryResult.Type;

/** Max HTML attachment size returned inline over the compressed RPC WebSocket. */
export const INLINE_HTML_RENDER_RPC_MAX_BYTES = 512 * 1024;

const SignedAssetRelativeUrl = TrimmedNonEmptyString.check(
  Schema.isMaxLength(16_384),
  Schema.isPattern(/^\/api\/assets\/(?!\.{1,2}\/)[\w.-]+\/(?!(?:\.|%2[eE]){1,2}$)[^/\\?#\s]+$/u),
);

export const AssetReadInlineHtmlInput = Schema.Struct({
  attachmentId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  fileName: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(255))),
});
export type AssetReadInlineHtmlInput = typeof AssetReadInlineHtmlInput.Type;

export const AssetReadInlineHtmlResult = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("inline"),
    html: Schema.String,
    sizeBytes: NonNegativeInt,
  }),
  Schema.Struct({
    kind: Schema.Literal("too_large"),
    sizeBytes: NonNegativeInt,
    relativeUrl: SignedAssetRelativeUrl,
    expiresAt: Schema.Number,
  }),
  Schema.Struct({
    kind: Schema.Literal("external_resources"),
    sizeBytes: NonNegativeInt,
    relativeUrl: SignedAssetRelativeUrl,
    expiresAt: Schema.Number,
  }),
]);
export type AssetReadInlineHtmlResult = typeof AssetReadInlineHtmlResult.Type;
