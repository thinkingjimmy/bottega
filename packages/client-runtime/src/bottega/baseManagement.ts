/**
 * [INPUT]: Trusted source session, authenticated project endpoints and private client storage.
 * [OUTPUT]: Explicit project grants and persistent, account-scoped revocation retries.
 * [POS]: Shared management operations for native, browser and desktop Base clients.
 * [PROTOCOL]: Update this header when making changes.
 */
import { AuthAccessWriteScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  BaseApprovalCard,
  BaseCatalog,
  BaseGrantInfo,
  BaseQuery,
  BaseScopePreview,
} from "@t3tools/contracts/bottega";
import { BaseProblem, decideAccess, type BaseEndpoint, type DeviceStore } from "./baseAccess.ts";
export type Destination = {
  mini: BaseEndpoint;
  projectId: ProjectId;
  title: string;
  label: string;
};
export async function destinations(
  endpoints: readonly { label: string; open: () => Promise<BaseEndpoint> }[],
) {
  const groups = await Promise.allSettled(
    endpoints.map(async ({ open, label }) => {
      const mini = await open();
      if (!mini.scopes.includes(AuthOrchestrationOperateScope)) return [];
      const projects = await mini.call<{ projectId: ProjectId; title: string }[]>({
        op: "destinations",
      });
      return projects.map((p) => ({ ...p, mini, label }));
    }),
  );
  return groups.flatMap((g) => (g.status === "fulfilled" ? g.value : [])) satisfies Destination[];
}
export async function authorizeProject(
  pro: BaseEndpoint,
  destination: Destination,
  catalog: BaseCatalog,
  tableId: string,
  query: BaseQuery,
  scheduled: boolean,
) {
  const { mini, projectId } = destination;
  const { target } = catalog.source;
  if (
    !pro.scopes.includes(AuthAccessWriteScope) ||
    !mini.scopes.includes(AuthOrchestrationOperateScope) ||
    (mini.identity.id === pro.identity.id &&
      target.kind === "project" &&
      target.projectId === projectId)
  )
    throw new BaseProblem({ code: "denied" });
  const card = await mini.call<
    Pick<BaseApprovalCard, "requestId" | "caller" | "version" | "selectionId">
  >({ op: "setup", projectId, query });
  const preview = await pro.call<BaseScopePreview>({
    op: "preview",
    scope: { source: catalog.source, tableId, query },
    asked: card.caller.asked,
  });
  const receipt = await decideAccess(mini, pro, card, preview, "project", scheduled);
  if (receipt.state !== "approved") throw new BaseProblem({ code: "unavailable" });
}

type Revocation = {
  pro: string;
  profile: string;
  mini: string;
  miniProfile?: string;
  grantId: string;
  version: number;
};
type Open = (id: string) => Promise<BaseEndpoint>;
const queueKey = (id: string) => "base-revocations:" + id;
const read = async (store: DeviceStore, id: string): Promise<Revocation[]> =>
  JSON.parse((await store.read(queueKey(id))) ?? "[]");
let sequence = Promise.resolve();
function edit(store: DeviceStore, id: string, update: (rows: Revocation[]) => Revocation[]) {
  const run = sequence.then(async () =>
    store.write(queueKey(id), JSON.stringify(update(await read(store, id)))),
  );
  sequence = run.catch(() => {});
  return run;
}
async function dispatch(store: DeviceStore, record: Revocation, open: Open) {
  const { pro, profile, mini, grantId, version, miniProfile } = record;
  const [source, recipient] = await Promise.allSettled([
    (async () => {
      const endpoint = await open(pro);
      if (endpoint.profile !== profile || endpoint.identity.id !== pro)
        throw new BaseProblem({ code: "identity" });
      const receipt = await endpoint.call<{ revoked: boolean }>({ op: "revoke", grantId, version });
      if (!receipt.revoked) throw new BaseProblem({ code: "denied" });
      await edit(store, pro, (items) =>
        items.filter(
          (i) => i.grantId !== grantId || i.version !== version || i.profile !== profile,
        ),
      );
    })(),
    (async () => {
      if (!miniProfile) throw new BaseProblem({ code: "offline" });
      const endpoint = await open(mini);
      if (endpoint.profile !== miniProfile || endpoint.identity.id !== mini)
        throw new BaseProblem({ code: "identity" });
      await endpoint.call({ op: "suspend", grantId, version, pro });
    })(),
  ]);
  return source.status === "fulfilled"
    ? "revoked"
    : recipient.status === "fulfilled"
      ? "pending"
      : "offline";
}
export async function revokeGrant(
  store: DeviceStore,
  endpoint: BaseEndpoint,
  g: BaseGrantInfo,
  miniProfile: string | undefined,
  open: Open,
) {
  const pro = endpoint.identity.id;
  const entry: Revocation = {
    pro,
    profile: endpoint.profile,
    grantId: g.grantId,
    version: g.version,
    mini: g.mini,
    ...(miniProfile ? { miniProfile } : {}),
  };
  await edit(store, pro, (items) => [
    ...items.filter((i) => i.grantId !== g.grantId || i.profile !== endpoint.profile),
    entry,
  ]);
  return dispatch(store, entry, open);
}
export async function syncRevocations(store: DeviceStore, environmentId: string, open: Open) {
  const entries = await read(store, environmentId);
  if (!entries.length) return;
  const endpoint = await open(environmentId).catch(() => undefined);
  for (const entry of entries) {
    if (entry.pro !== environmentId || entry.profile !== endpoint?.profile) continue;
    await dispatch(store, entry, (id) =>
      id === environmentId ? Promise.resolve(endpoint) : open(id),
    );
  }
}
export async function pendingRevocations(store: DeviceStore, endpoint: BaseEndpoint) {
  return (await read(store, endpoint.identity.id))
    .filter((r) => r.profile === endpoint.profile)
    .map((r) => r.grantId);
}
