/**
 * [INPUT]: The current account, computer, model catalog and resolved selections.
 * [OUTPUT]: Device consent scoped to a service and its purpose, checked again on delivery.
 * [POS]: Shared decision for mobile sends, independent of UI and credential storage.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

export interface AiRequest {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly modelSelection?: ModelSelection | undefined;
  readonly purpose?: "conversation" | "app" | "schedule" | "review";
  readonly appId?: string;
  readonly includeQueue?: boolean;
}

export function resolveSharingTarget(
  request: AiRequest,
  readThread: (
    id: ThreadId,
  ) => Pick<EnvironmentThreadShell, "projectId" | "modelSelection"> | null | undefined,
) {
  // A selected chat model does not determine the project's title and branch services.
  const thread =
    request.threadId && (!request.projectId || !request.modelSelection)
      ? readThread(request.threadId)
      : null;
  const projectId = request.projectId ?? thread?.projectId ?? null;
  const selection = request.modelSelection ?? thread?.modelSelection;
  if (request.threadId && !projectId) return null;
  return selection ? { projectId, selection } : null;
}

type Selection = { readonly instanceId: string; readonly model: string };
type Service = {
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

export interface SharingInput {
  readonly account: string;
  readonly computer: string;
  readonly label: string;
  readonly selection: Selection;
  readonly providers: readonly Service[];
  readonly helpers?: readonly Selection[];
  readonly purpose?: string | undefined;
}

function recipient(input: SharingInput, selection: Selection) {
  const service = input.providers.find((item) => item.instanceId === selection.instanceId);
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
  const id = JSON.stringify([
    input.account,
    input.computer,
    input.purpose ?? "conversation",
    service.instanceId,
    service.driver,
    via,
    endpoint,
    ...route,
  ]);
  return { id, label };
}

export function sharingScope(input: SharingInput) {
  const rows = new Map<string, string>();
  for (const selection of [input.selection, ...(input.helpers ?? [])]) {
    const target = recipient(input, selection);
    if (!target) return null;
    rows.set(target.id, rows.get(target.id) ?? target.label);
  }
  return {
    account: input.account,
    computer: input.label,
    ids: [...rows.keys()],
    services: [...rows.values()],
  };
}

type Scope = NonNullable<ReturnType<typeof sharingScope>>;

export interface SharingGrant {
  readonly account: string;
  readonly id: string;
  readonly token: string;
}

export function createSharingGate(store: {
  read: () => readonly SharingGrant[];
  write: (grants: readonly SharingGrant[]) => void;
  token: () => string;
}) {
  let revision = 0;
  let prompting = false;
  // A queued turn belongs to the original approvals, even if the same service is allowed later.
  function receipt(scope: Scope | null) {
    if (!scope) return undefined;
    const allowed = store.read();
    const tokens = scope.ids.map((id) => allowed.find((grant) => grant.id === id)?.token);
    return tokens.every(Boolean) ? tokens.join(".") : undefined;
  }
  const permits = (scope: Scope | null) => receipt(scope) !== undefined;
  return {
    permits,
    receipt,
    has: (account: string) => store.read().some((grant) => grant.account === account),
    revoke(account: string) {
      revision++;
      store.write(store.read().filter((grant) => grant.account !== account));
    },
    async request(read: () => Scope | null, ask: (scope: Scope) => Promise<boolean>) {
      const scope = read();
      if (!scope) return false;
      if (permits(scope)) return true;
      if (prompting) return false;
      const before = revision;
      prompting = true;
      try {
        if (!(await ask(scope)) || before !== revision) return false;
        const latest = read();
        if (!latest || JSON.stringify(latest.ids) !== JSON.stringify(scope.ids)) return false;
        const allowed = store.read();
        const added = scope.ids.filter((id) => !allowed.some((grant) => grant.id === id));
        store.write([
          ...allowed,
          ...added.map((id) => ({ account: scope.account, id, token: store.token() })),
        ]);
        return true;
      } finally {
        prompting = false;
      }
    },
  };
}
