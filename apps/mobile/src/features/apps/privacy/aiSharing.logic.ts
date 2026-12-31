/**
 * [INPUT]: The current account, computer, model catalog and resolved selections.
 * [OUTPUT]: Device consent scoped to a service and its purpose, checked again on delivery.
 * [POS]: Shared decision for mobile sends, independent of UI and credential storage.
 * [PROTOCOL]: Update this header when making changes.
 */

import { appSourceKey, type AppSource } from "@t3tools/contracts/bottega";
import { aiRecipient, type AiService } from "@t3tools/contracts/bottega";
import type { GitStackedAction } from "@t3tools/contracts/git";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

export interface AiRequest {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly threadId?: ThreadId | undefined;
  readonly modelSelection?: ModelSelection | undefined;
  readonly onDecline?: () => void;
  readonly purpose?:
    | "conversation"
    | "app"
    | "schedule"
    | "review"
    | "title"
    | "git"
    | "appTask"
    | "feedback";
  readonly app?: AppSource;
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
export interface SharingInput {
  readonly account: string;
  readonly computer: string;
  readonly label: string;
  readonly selection: Selection;
  readonly providers: readonly AiService[];
  readonly queue?: readonly { id: string; updatedAt: number; selection: Selection }[];
  readonly helpers?: readonly Selection[];
  readonly app?: AppSource;
  readonly purpose?: string | undefined;
}

export function needsGitGeneration(input: {
  readonly action: GitStackedAction;
  readonly commitMessage?: string | undefined;
}) {
  return (
    input.action === "create_pr" ||
    input.action === "commit_push_pr" ||
    (input.action !== "push" && !input.commitMessage?.trim())
  );
}

export function sharingScope(input: SharingInput) {
  if ((input.purpose === "appTask" || input.purpose === "app") && !input.app) return null;
  const purpose = input.app ? [input.purpose, appSourceKey(input.app)] : input.purpose;
  const rows = new Map<string, string>();
  const routes: string[] = [];
  for (const selection of [
    input.selection,
    ...(input.helpers ?? []),
    ...(input.queue?.map((item) => item.selection) ?? []),
  ]) {
    const target = aiRecipient(input.providers, selection);
    if (!target) return null;
    routes.push(target.id);
    // Preserve existing on-device grants. Only the recipient portion crosses the wire.
    const id = JSON.stringify([
      input.account,
      input.computer,
      purpose ?? "conversation",
      ...target.parts,
    ]);
    rows.set(id, rows.get(id) ?? target.label);
  }
  const helpers = [...new Set(routes.slice(1, 1 + (input.helpers?.length ?? 0)))];
  return {
    account: input.account,
    computer: input.label,
    queue: input.queue && {
      messages: input.queue.map(({ id, updatedAt }, index) => ({
        id,
        updatedAt,
        service: routes[1 + (input.helpers?.length ?? 0) + index]!,
      })),
      helpers,
    },
    ids: [...rows.keys()],
    approved: { service: routes[0]!, helpers },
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
    scope(input: SharingInput) {
      // Conversation consent covers titles. A title-only choice cannot authorize sending messages.
      if (input.purpose === "title") {
        const chat = sharingScope({ ...input, purpose: "conversation" });
        if (permits(chat)) return chat;
      }
      return sharingScope(input);
    },
    permits,
    receipt,
    approval(scope: Scope | null) {
      return permits(scope) ? scope?.approved : undefined;
    },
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
        if (
          !latest ||
          JSON.stringify(latest.ids) !== JSON.stringify(scope.ids) ||
          JSON.stringify(latest.queue) !== JSON.stringify(scope.queue)
        )
          return false;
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
