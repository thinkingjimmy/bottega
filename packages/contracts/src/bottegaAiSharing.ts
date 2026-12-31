/**
 * [INPUT]: A model selection and the host's current provider catalog.
 * [OUTPUT]: Recipient identities, without credentials, and per-operation delivery limits.
 * [POS]: Shared by the iOS permission prompt and host delivery checks.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Schema from "effect/Schema";

const Destination = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(4096));
export const ApprovedAi = Schema.Struct({
  service: Destination,
  helpers: Schema.Array(Destination).check(Schema.isMaxLength(16)),
});
export type ApprovedAi = typeof ApprovedAi.Type;
export const approvedAiFields = { approvedAi: Schema.optional(ApprovedAi) };

export const ApprovedQueue = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      updatedAt: Schema.Number,
      service: Destination,
    }),
  ),
  helpers: ApprovedAi.fields.helpers,
});
export type ApprovedQueue = typeof ApprovedQueue.Type;
export const approvedQueueFields = { approvedQueue: Schema.optional(ApprovedQueue) };

type Selection = { readonly instanceId: string; readonly model: string };
export type AiService = {
  readonly driver: string;
  readonly displayName?: string | undefined;
  readonly auth?: { readonly endpoint?: string | undefined; readonly type?: string | undefined };
  readonly instanceId: string;
  readonly models: readonly {
    readonly slug: string;
    readonly name: string;
    readonly aliases?: readonly string[] | undefined;
    readonly subProvider?: string | undefined;
  }[];
};

export function aiRecipient(providers: readonly AiService[], selection: Selection) {
  const service = providers.find((item) => item.instanceId === selection.instanceId);
  if (!service) return null;
  const model = service.models.find(
    (entry) => entry.slug === selection.model || entry.aliases?.includes(selection.model),
  );
  let endpoint: string | undefined;
  if (service.auth?.endpoint) {
    try {
      const url = new URL(service.auth.endpoint);
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      endpoint = url.origin;
    } catch {
      return null;
    }
  } else if (service.auth?.type === "customEndpoint") return null;
  const cloud =
    service.auth?.type === "bedrock"
      ? "Amazon Bedrock"
      : service.auth?.type === "vertex"
        ? "Google Vertex AI"
        : undefined;
  const known =
    service.driver === "codex"
      ? "OpenAI"
      : service.driver === "claudeAgent"
        ? "Anthropic"
        : undefined;
  const via = service.displayName || service.driver;
  // A gateway can route two model IDs to different companies under the same display name.
  const slug = model?.slug ?? selection.model;
  const prefix = slug.includes("/") ? slug.split("/")[0] : "";
  const gateway =
    service.driver === "opencode" && prefix === "opencode"
      ? "OpenCode Zen"
      : service.driver === "opencode" && prefix === "opencode-go"
        ? "OpenCode Go"
        : undefined;
  const backend = cloud ?? gateway ?? model?.subProvider ?? (endpoint ? undefined : known);
  const route =
    backend && !gateway && service.driver !== "openrouter" && prefix !== "openrouter"
      ? [backend, prefix]
      : [backend, slug];
  const serviceName = gateway && via === "OpenCode" ? gateway : via;
  const label = [
    ...new Set([serviceName, endpoint, backend ?? prefix, model?.name ?? slug].filter(Boolean)),
  ].join(" · ");
  const parts = [service.instanceId, service.driver, via, endpoint, ...route];
  return { id: JSON.stringify(parts), parts, label };
}

export function allowsAiService(
  allowed: readonly string[],
  providers: readonly AiService[],
  selection: Selection,
) {
  const actual = aiRecipient(providers, selection);
  return actual !== null && allowed.includes(actual.id);
}
