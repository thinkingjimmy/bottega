/**
 * [INPUT]: Secure platform storage and the environment's authenticated Base RPC.
 * [OUTPUT]: A pinned endpoint using a distinct per-environment client key pair.
 * [POS]: Runs only in a trusted client with native Web Crypto support.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import {
  BASE_ACCESS_PROTOCOL,
  BasePublicIdentity,
  type BaseClientCommand,
} from "@t3tools/contracts/bottega";
import {
  generateBaseKeys,
  identifyBase,
  openBase,
  parseBaseEnvelope,
  sealBase,
  verifyBaseIdentity,
  type BaseKeys,
} from "@t3tools/shared/bottega/baseEnvelope";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  BaseProblem,
  editDeviceValue,
  type BaseEndpoint,
  type BaseRpc,
  type DeviceStore,
} from "./baseAccess.ts";
const decodeIdentity = Schema.decodeUnknownSync(BasePublicIdentity);
export async function connectBase(
  id: string,
  trusted: boolean,
  rpc: BaseRpc,
  store: DeviceStore,
  code?: string,
): Promise<BaseEndpoint> {
  const send = async (packet: string) => {
    const response = await rpc({ version: 1, packet });
    if (response.version !== 1) throw new BaseProblem({ code: "unsupported" });
    return response.packet;
  };
  const key = "base-client:" + id;
  const pin = await store.read(key + ":pin");
  const peer = decodeIdentity(JSON.parse(await send("identity")), {
    onExcessProperty: "error",
  });
  if (id !== peer.id) throw new BaseProblem({ code: "identity" });
  const [check, secret] = code?.trim().split(/\s+/u) ?? [];
  const changed = !!pin && peer.fingerprint !== pin;
  const needsCode = changed || (!pin && !trusted);
  if (
    (needsCode || code !== undefined) &&
    (!secret || !check || check !== peer.fingerprint.slice(0, 12))
  )
    throw new BaseProblem({ code: changed ? "changed" : "verify" });
  await verifyBaseIdentity(peer, needsCode ? peer.fingerprint : (pin ?? peer.fingerprint));
  const privateKeys: BaseKeys = await editDeviceValue(store, key, async () => {
    const cached = await store.read(key);
    if (cached) return JSON.parse(cached) as BaseKeys;
    const keys = await generateBaseKeys();
    await store.write(key, JSON.stringify(keys));
    return keys;
  });
  const self = { privateKeys, identity: await identifyBase("client", privateKeys) };
  const call = async <T>(command: BaseClientCommand): Promise<T> => {
    const requestId = SecureRandom.uuidV4Unsafe();
    const envelope = await sealBase(
      self,
      peer,
      "client",
      "request",
      requestId,
      command,
      Effect.runSync(Clock.currentTimeMillis),
    );
    const raw = await send(JSON.stringify({ peer: self.identity, body: JSON.stringify(envelope) }));
    const response = await openBase(self, peer, parseBaseEnvelope(raw), {
      direction: "response",
      purposes: ["client"],
      requestId,
      now: Effect.runSync(Clock.currentTimeMillis),
    });
    const outcome = response.data as { ok: boolean; value: T; error: string };
    if (!outcome.ok) throw new BaseProblem({ code: outcome.error });
    return outcome.value;
  };
  const connected = await call<Omit<BaseEndpoint, "call"> & { protocol: string }>({
    op: "connect",
    ...(secret ? { code: secret } : {}),
  });
  if (connected.protocol !== BASE_ACCESS_PROTOCOL) throw new BaseProblem({ code: "unsupported" });
  if (peer.fingerprint !== connected.identity.fingerprint)
    throw new BaseProblem({ code: "changed" });
  if (!pin || changed)
    await editDeviceValue(store, key + ":pin", async () => {
      const current = await store.read(key + ":pin");
      if (current !== pin && current !== peer.fingerprint)
        throw new BaseProblem({ code: "changed" });
      await store.write(key + ":pin", peer.fingerprint);
    });
  return { ...connected, call };
}
