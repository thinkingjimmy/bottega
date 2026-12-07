/**
 * [INPUT]: The deployed relay version, its designated DNS credential, the target zone, and a reviewed preview.
 * [OUTPUT]: A read-only preview or an existing-code Worker deployment with its DNS scope moved.
 * [POS]: The Connect-only path of the production relay workflow, independent of the Alchemy stack.
 * [PROTOCOL]: Update this header when making changes.
 */
// @effect-diagnostics globalConsole:off globalFetch:off nodeBuiltinImport:off - The deployment runs with Node before workspace packages are installed.
import * as NodeCrypto from "node:crypto";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import {
  activeZoneId,
  cloudflarePages,
  cloudflareReader,
  productionManagedTunnelName,
} from "./cloudflare-read.ts";
import { hasComputerDns, verifyTunnelCertificate } from "./tunnel-cutover.ts";

interface Zone {
  id: string;
  name: string;
}
interface Binding {
  type: string;
  text?: string;
}
type Bindings = Record<string, Binding>;
interface Version {
  id: string;
  number: number;
  env: Bindings;
  annotations?: Record<string, string>;
}
interface Policy {
  effect: string;
  resources: Record<string, unknown>;
  permission_groups: { id: string; meta?: unknown }[];
}
interface Token {
  id: string;
  name: string;
  status: string;
  policies: Policy[];
  condition?: unknown;
  expires_on?: string;
  not_before?: string;
}
type Read = ReturnType<typeof cloudflareReader>;

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export async function cloudflareResult<T>(method: string, res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as {
    success: boolean;
    result: T;
    errors?: { code: number }[];
  } | null;
  requireThat(
    res.ok && body?.success,
    `Cloudflare ${method} failed (HTTP ${res.status}, code ${body?.errors?.[0]?.code ?? "unknown"}).`,
  );
  return body!.result;
}

function only<T>(values: T[], subject: string): T {
  requireThat(values.length === 1, `Expected exactly one ${subject}.`);
  return values[0]!;
}

export function moveDnsScope(
  policies: Policy[],
  from: string,
  to: string,
  dns: string[],
): Policy[] {
  const resource = (zone: string) => `com.cloudflare.api.account.zone.${zone}`;
  const policy = only(
    policies.filter((p) => p.permission_groups.some((g) => dns.includes(g.id))),
    "DNS policy",
  );
  requireThat(
    dns.length === 2 &&
      new Set(dns).size === 2 &&
      policy.effect === "allow" &&
      NodeUtil.isDeepStrictEqual(
        policy.permission_groups.map((g) => g.id).sort(),
        [...dns].sort(),
      ) &&
      NodeUtil.isDeepStrictEqual(policy.resources, { [resource(from)]: "*" }),
    "The runtime token must grant exactly DNS Read and DNS Write in the source zone.",
  );
  return policies.map((p) => (p === policy ? { ...p, resources: { [resource(to)]: "*" } } : p));
}

export function workerPatch(
  env: Bindings,
  from: Zone,
  to: Zone,
  apiZoneId: string,
  mode: string,
): Bindings {
  requireThat(
    env.ManagedEndpointZone_name?.type === "plain_text" &&
      env.ManagedEndpointZone_name.text === from.name &&
      env.ManagedEndpointZone_zoneId?.type === "plain_text" &&
      env.ManagedEndpointZone_zoneId.text === from.id &&
      env.RELAY_TUNNEL_ZONE_NAME?.type === "secret_text" &&
      env.RELAY_LEGACY_TUNNEL_CLEANUP_MODE?.type === "secret_text" &&
      (!env.RelayApiZone_zoneId ||
        (env.RelayApiZone_zoneId.type === "plain_text" &&
          env.RelayApiZone_zoneId.text === apiZoneId)),
    "The serving Worker's Connect bindings do not match the source zone.",
  );
  return {
    ManagedEndpointZone_name: { type: "plain_text", text: to.name },
    ManagedEndpointZone_zoneId: { type: "plain_text", text: to.id },
    RelayApiZone_zoneId: { type: "plain_text", text: apiZoneId },
    RELAY_TUNNEL_ZONE_NAME: { type: "secret_text", text: to.name },
    RELAY_LEGACY_TUNNEL_CLEANUP_MODE: { type: "secret_text", text: mode },
  };
}

interface PublishActions {
  serving(): Promise<string>;
  route(id: string): Promise<void>;
  confirmed(id: string): Promise<boolean>;
  markRollback(): Promise<void>;
  move(mayWrite: boolean): Promise<void>;
  restore(): Promise<void>;
  health(): Promise<void>;
}

export function checkApproval(
  attached: boolean,
  fingerprint: string,
  reviewed: string | undefined,
  signedOut: boolean,
) {
  requireThat(
    !attached && signedOut && reviewed === fingerprint,
    "Apply requires confirmed computer sign-out, an empty inventory, and the current preview fingerprint.",
  );
}

export function verifyRollbackMarker(v: Version, candidate: Version, tag: string, message: string) {
  requireThat(
    v.annotations?.["workers/tag"] === tag &&
      v.annotations?.["workers/message"] === message &&
      v.number > candidate.number &&
      NodeUtil.isDeepStrictEqual(v.env, candidate.env),
    "Could not verify the pending rollback.",
  );
}

export async function publishConnect(
  base: string,
  candidate: string,
  a: PublishActions,
  previous: { latestVersion: string; rollback?: boolean } = { latestVersion: base },
) {
  const unconfirmed = new Error(
    "The traffic switch is unconfirmed. Check the live deployment before retrying the same preview.",
  );
  async function observe(id: string) {
    if (!(await a.confirmed(id).catch(() => false))) {
      throw unconfirmed;
    }
  }
  async function route(id: string) {
    await a.route(id).catch(() => undefined);
    await observe(id);
  }
  // Persisted intent means a previous POST can still arrive. Observe its outcome without posting again.
  if (previous.rollback) {
    await observe(base);
    await a.restore();
    throw new Error(
      "The previous Connect deployment rolled back. Its original DNS scope is restored.",
    );
  }
  const fresh = previous.latestVersion === base;
  if (!fresh) await observe(candidate);
  const active = await a.serving();
  requireThat(active === base || active === candidate, "Production changed after the preview.");
  // A DNS PUT can still arrive after its response was lost. Only a confirmed move can be undone.
  await a.move(fresh);
  try {
    requireThat((await a.serving()) === active, "Production changed before traffic could move.");
    if (active === base) await route(candidate);
    await a.health();
  } catch (error) {
    // A timed-out POST may take effect later. Keep the grant with the pending destination.
    if (error === unconfirmed) throw error;
    const active = await a.serving();
    requireThat(
      active === base || active === candidate,
      "A different Worker deployment is serving. Inspect its DNS scope before recovery.",
    );
    if (active === candidate) {
      await a.markRollback();
      await route(base);
    }
    await a.restore();
    throw error;
  }
}

async function matching<T>(read: Read, path: string, match: (row: T) => boolean, subject: string) {
  const rows: T[] = [];
  for await (const page of cloudflarePages<T>(read, path, {}, 50)) rows.push(...page.filter(match));
  return only(rows, subject);
}

function tokenBody(t: Token) {
  const { name, status, condition, expires_on, not_before } = t;
  // Policy IDs and permission-group names are generated by Cloudflare. A PUT replaces all writable fields.
  const policies = t.policies
    .map((p) => ({
      effect: p.effect,
      resources: p.resources,
      permission_groups: p.permission_groups
        .map(({ id, meta }) => (meta === undefined ? { id } : { id, meta }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) =>
      JSON.stringify(a.permission_groups).localeCompare(JSON.stringify(b.permission_groups)),
    );
  return { name, status, condition, expires_on, not_before, policies };
}

async function hasProductionTunnel(read: Read, root: string) {
  for await (const page of cloudflarePages<{ name: string }>(read, root + "/cfd_tunnel", {
    is_deleted: "false",
  })) {
    if (page.some((t) => productionManagedTunnelName.test(t.name))) return true;
  }
  return false;
}

async function main() {
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    CLOUDFLARE_API_TOKEN: credential,
    CONNECT_RUNTIME_TOKEN_NAME: tokenName,
    RELAY_API_ZONE_NAME: source,
    RELAY_TUNNEL_ZONE_NAME: target,
    RELAY_DOMAIN: relay,
    RELAY_LEGACY_TUNNEL_CLEANUP_MODE: mode,
    GITHUB_SHA: commit,
  } = process.env;
  requireThat(
    account &&
      credential &&
      tokenName?.startsWith("BottegaRelay-ApiToken-prod-") &&
      source &&
      target &&
      source !== target &&
      relay === `relay.${source}` &&
      mode === "enabled" &&
      commit &&
      /^[a-f0-9]{40}$/.test(commit),
    "Set the production Connect cutover environment and its designated runtime token name.",
  );
  const read = cloudflareReader(credential);
  const root = `/accounts/${account}`;
  async function write<T>(method: string, path: string, data: unknown): Promise<T> {
    const res = await fetch("https://api.cloudflare.com/client/v4" + path, {
      method,
      redirect: "error",
      headers: { authorization: `Bearer ${credential}`, "content-type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(25_000),
    });
    return cloudflareResult<T>(method, res);
  }
  const [oldId, newId, domains, designated, groups] = await Promise.all([
    activeZoneId(read, account, source),
    activeZoneId(read, account, target),
    read<{ hostname: string; service: string; zone_id: string }[]>(root + "/workers/domains", {
      hostname: relay,
    }),
    matching<Token>(
      read,
      root + "/tokens",
      (t) => t.name === tokenName && t.status === "active",
      "designated runtime token",
    ),
    read<{ name: string; id: string }[]>(root + "/tokens/permission_groups", {
      scope: "com.cloudflare.api.account.zone",
    }),
    verifyTunnelCertificate(relay, target),
  ]);
  const domain = only(
    domains.result.filter((d) => d.hostname === relay && d.zone_id === oldId),
    "production relay domain",
  );
  const worker = await matching<{ id: string; name: string }>(
    read,
    root + "/workers/workers",
    (w) => w.name === domain.service,
    "production Worker",
  );
  const versions = root + "/workers/workers/" + encodeURIComponent(worker.id) + "/versions";
  const getVersion = async (id: string) => (await read<Version>(versions + "/" + id)).result;
  const deployments =
    root + "/workers/scripts/" + encodeURIComponent(domain.service) + "/deployments";
  const tokenPath = root + "/tokens/" + encodeURIComponent(designated.id);
  const dns = ["DNS Read", "DNS Write"].map(
    (n) =>
      only(
        groups.result.filter((g) => g.name === n),
        n,
      ).id,
  );
  async function serving() {
    const page = await read<{
      deployments: { created_on: string; versions: { percentage: number; version_id: string }[] }[];
    }>(deployments);
    const newest = page.result.deployments.sort((a, b) =>
      b.created_on.localeCompare(a.created_on),
    )[0];
    const live = only(newest?.versions ?? [], "serving version");
    requireThat(
      live.percentage === 100,
      "The Worker must have a single version serving all traffic.",
    );
    return live.version_id;
  }
  const liveId = await serving();
  const [live, latest, token] = await Promise.all([
    getVersion(liveId),
    getVersion("latest"),
    read<Token>(tokenPath),
  ]);
  const marker = `Bottega Connect ${target} ${mode}`;
  const rollback =
    /^Connect rollback ([a-f0-9]{24}) from ([a-f0-9-]{36}) via ([a-f0-9-]{36})$/.exec(
      latest.annotations?.["workers/message"] ?? "",
    );
  let base = live;
  let staged = latest;
  if (rollback) {
    const original = rollback[2]!;
    const candidate = rollback[3]!;
    requireThat(liveId === original || liveId === candidate, "The relay changed during rollback.");
    [base, staged] = await Promise.all([getVersion(original), getVersion(candidate)]);
  } else if (base.env.ManagedEndpointZone_zoneId?.text === newId) {
    const original = /^Connect [a-f0-9]{24} from ([a-f0-9-]{36})$/.exec(
      base.annotations?.["workers/message"] ?? "",
    )?.[1];
    requireThat(
      original && base.annotations?.["workers/tag"] === marker && latest.id === liveId,
      "The serving version does not belong to this Connect cutover.",
    );
    base = await getVersion(original);
  }
  const baseId = base.id;
  const actual = tokenBody(token.result);
  requireThat(
    actual.name === tokenName &&
      actual.status === "active" &&
      base.env.ALCHEMY_STAGE?.text === "prod" &&
      base.env.ApiToken_accountId?.text === account,
    "The Worker and runtime credential must belong to this production stack.",
  );
  const scopeIsNew = actual.policies.some((p) =>
    Object.hasOwn(p.resources, "com.cloudflare.api.account.zone." + newId),
  );
  const before = scopeIsNew
    ? { ...actual, policies: moveDnsScope(actual.policies, newId, oldId, dns) }
    : actual;
  const after = { ...before, policies: moveDnsScope(before.policies, oldId, newId, dns) };
  async function health() {
    for (let i = 0; i < 5; i++) {
      if (i) await NodeTimersPromises.setTimeout(2000);
      const ok = await fetch(`https://${relay}/health`, {
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      })
        .then(
          async (res) =>
            res.status === 200 && ((await res.json()) as { ok?: unknown } | null)?.ok === true,
        )
        .catch(() => false);
      if (ok) return;
    }
    throw new Error("The production relay health check failed.");
  }
  const patch = workerPatch(
    base.env,
    { id: oldId, name: source },
    { id: newId, name: target },
    oldId,
    mode,
  );
  const fingerprint = NodeCrypto.createHash("sha256")
    .update(JSON.stringify([commit, baseId, designated.id, before, patch]))
    .digest("hex")
    .slice(0, 24);
  const annotations = {
    "workers/tag": marker,
    "workers/message": `Connect ${fingerprint} from ${baseId}`,
  };
  function verifyCandidate(v: Version) {
    const redacted = Object.fromEntries(
      Object.entries(patch).map(([k, b]) => [k, b.type === "secret_text" ? { type: b.type } : b]),
    );
    requireThat(
      v.number === base.number + 1 &&
        v.annotations?.["workers/tag"] === marker &&
        v.annotations?.["workers/message"] === annotations["workers/message"] &&
        NodeUtil.isDeepStrictEqual(v.env, { ...base.env, ...redacted }),
      "The staged version differs from the reviewed Connect settings.",
    );
  }
  if (staged.id !== baseId) verifyCandidate(staged);
  const rollbackMessage = (candidateId: string) =>
    `Connect rollback ${fingerprint} from ${baseId} via ${candidateId}`;
  function checkMarker(v: Version, candidate: Version) {
    verifyRollbackMarker(v, candidate, marker, rollbackMessage(candidate.id));
  }
  if (rollback) checkMarker(latest, staged);
  const attachments = () =>
    Promise.all([
      hasComputerDns(read, oldId, source),
      hasComputerDns(read, newId, target),
      hasProductionTunnel(read, root),
    ]);
  const attached = (await attachments()).some(Boolean);
  console.log(
    `Connect preview ${fingerprint}: move the runtime DNS grant from ${source} to ${target}, use the new tunnel zone, and enable legacy cleanup. Keep the deployed Worker code and the relay API zone.`,
  );
  console.log(attached ? "Computers must unlink before apply." : "The device drain is complete.");
  if (process.env.RELAY_APPLY !== "true") return;
  checkApproval(
    attached,
    fingerprint,
    process.env.CONNECT_PREVIEW,
    process.env.CONNECT_SIGNED_OUT === "true",
  );
  const candidate =
    staged.id === baseId
      ? await write<Version>("PATCH", versions + "/latest?deploy=false", {
          env: patch,
          annotations,
        })
      : staged;
  verifyCandidate(await getVersion(candidate.id));
  requireThat(
    !(await attachments()).some(Boolean),
    "A computer linked during staging. Unlink it before applying.",
  );
  async function ensureScope(expected: typeof before, wanted: typeof before, mayWrite: boolean) {
    const current = tokenBody((await read<Token>(tokenPath)).result);
    if (NodeUtil.isDeepStrictEqual(current, wanted)) return;
    requireThat(
      NodeUtil.isDeepStrictEqual(current, expected),
      "The runtime token changed outside this cutover.",
    );
    requireThat(
      mayWrite,
      "A prior DNS transfer is unconfirmed. Check the runtime token and traffic before retrying.",
    );
    await write("PUT", tokenPath, wanted).catch(() => undefined);
    for (let i = 0; i < 5; i++) {
      if (i) await NodeTimersPromises.setTimeout(1500);
      const observed = await read<Token>(tokenPath).catch(() => undefined);
      if (observed && NodeUtil.isDeepStrictEqual(tokenBody(observed.result), wanted)) return;
    }
    throw new Error(
      "The runtime DNS transfer is unconfirmed. Keep computers signed out and check the token and live deployment.",
    );
  }
  await publishConnect(
    baseId,
    candidate.id,
    {
      serving,
      move: (mayWrite) => ensureScope(before, after, mayWrite),
      restore: () => ensureScope(after, before, true),
      health,
      markRollback: async () => {
        // An inactive annotation-only version records rollback intent before changing traffic.
        requireThat(
          (await getVersion("latest")).id === candidate.id,
          "The staged version changed before rollback.",
        );
        const result = await write<Version>("PATCH", versions + "/latest?deploy=false", {
          annotations: { ...annotations, "workers/message": rollbackMessage(candidate.id) },
        });
        checkMarker(await getVersion(result.id), candidate);
      },
      route: async (id) => {
        await write("POST", deployments, {
          strategy: "percentage",
          versions: [{ version_id: id, percentage: 100 }],
        });
      },
      confirmed: async (id) => {
        for (let i = 0; i < 5; i++) {
          if ((await serving()) === id) return true;
          await NodeTimersPromises.setTimeout(1500);
        }
        return false;
      },
    },
    { latestVersion: latest.id, rollback: Boolean(rollback) },
  );
  console.log(
    "Connect settings are deployed. The runtime DNS scope and relay health are verified.",
  );
}

if (import.meta.main)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
