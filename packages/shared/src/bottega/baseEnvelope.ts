/**
 * [INPUT]: Independently pinned Base signing and encryption keys, a purpose and a bounded message.
 * [OUTPUT]: Signed and encrypted Base messages and verified replay identifiers.
 * [POS]: Shared by authenticated clients and the dedicated Base transport. No session tokens.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import {
  CompactEncrypt,
  CompactSign,
  base64url,
  compactDecrypt,
  compactVerify,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
} from "jose";

export const basePath = "/api/bottega/base-access/v1";
export const envelopeLimit = 2_000_000;
const ttl = 60_000;
// A handset can run ahead of its paired computer. The signed expiry still applies.
const maxClockLead = 30_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const signing = "ES256";
const exchange = "ECDH-ES";
const cipher = "A256GCM";

export type BaseKeys = { signing: JWK; encryption: JWK };
type PublicPoint = JWK & { kty: "EC"; crv: "P-256"; x: string; y: string };
export type BaseIdentity = {
  id: string;
  fingerprint: string;
  keys: { signing: PublicPoint; encryption: PublicPoint };
};
export type BasePrincipal = { identity: BaseIdentity; privateKeys: BaseKeys };
export type BasePurpose =
  | "activate"
  | "resolveAttempt"
  | "query"
  | "close"
  | "status"
  | "collect"
  | "deliver"
  | "retire"
  | "client"
  | "routes"
  | "writeCheck"
  | "writeIntent"
  | "writeReceipt";
type Direction = "request" | "response";
type Envelope = { version: 1; kid: string; ciphertext: string };
const invalid = () => new Error("Base verification failed.");

export async function baseDigest(value: unknown) {
  return base64url.encode(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        encoder.encode(
          JSON.stringify(value, (_key, v: unknown) =>
            v && typeof v === "object" && !Array.isArray(v)
              ? Object.fromEntries(
                  Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
                )
              : v,
          ),
        ),
      ),
    ),
  );
}

function publicKey(key: JWK): PublicPoint {
  if (
    key.kty !== "EC" ||
    key.crv !== "P-256" ||
    !key.x ||
    !key.y ||
    key.x.length !== 43 ||
    key.y.length !== 43
  )
    throw invalid();
  return { kty: "EC", crv: "P-256", x: key.x, y: key.y };
}

export async function identifyBase(id: string, keys: BaseKeys): Promise<BaseIdentity> {
  if (!id || id.length > 256) throw invalid();
  const exposed = { signing: publicKey(keys.signing), encryption: publicKey(keys.encryption) };
  if (exposed.signing.x === exposed.encryption.x) throw invalid();
  return { id, keys: exposed, fingerprint: await baseDigest([id, exposed]) };
}

export async function generateBaseKeys(): Promise<BaseKeys> {
  const [sig, enc] = await Promise.all([
    generateKeyPair(signing, { extractable: true }),
    generateKeyPair(exchange, { extractable: true }),
  ]);
  return { signing: await exportJWK(sig.privateKey), encryption: await exportJWK(enc.privateKey) };
}

export async function verifyBaseIdentity(peer: BaseIdentity, pin: string) {
  if (peer.keys.signing.d !== undefined || peer.keys.encryption.d !== undefined) throw invalid();
  const identity = await identifyBase(peer.id, peer.keys);
  if (identity.fingerprint !== pin || peer.fingerprint !== pin) throw invalid();
  return identity;
}

export async function sealBase(
  self: BasePrincipal,
  peer: BaseIdentity,
  purpose: BasePurpose,
  direction: Direction,
  requestId: string,
  data: unknown,
  now: number,
): Promise<Envelope> {
  const recipient = await verifyBaseIdentity(peer, peer.fingerprint);
  const payload = encoder.encode(
    JSON.stringify({
      version: 1,
      method: "POST",
      path: basePath,
      from: self.identity.fingerprint,
      to: recipient.fingerprint,
      purpose,
      direction,
      requestId,
      nonce: SecureRandom.uuidV4Unsafe(),
      issued: now,
      expires: now + ttl,
      data,
    }),
  );
  if (payload.length > 1_100_000) throw invalid();
  const signed = await new CompactSign(payload)
    .setProtectedHeader({ alg: signing, typ: "bottega-base+jws" })
    .sign(await importJWK(self.privateKeys.signing, signing));
  const ciphertext = await new CompactEncrypt(encoder.encode(signed))
    .setProtectedHeader({ alg: exchange, enc: cipher })
    .encrypt(await importJWK(recipient.keys.encryption, exchange));
  return { version: 1, kid: self.identity.fingerprint, ciphertext };
}

export function parseBaseEnvelope(raw: string): Envelope {
  if (raw.length > envelopeLimit) throw invalid();
  const envelope = JSON.parse(raw) as Envelope;
  if (
    envelope.version !== 1 ||
    typeof envelope.kid !== "string" ||
    envelope.kid.length !== 43 ||
    typeof envelope.ciphertext !== "string" ||
    Object.keys(envelope).length !== 3
  )
    throw invalid();
  return envelope;
}

// The receiver consumes the nonce durably before dispatch. A response must match its own request.
export async function openBase(
  self: BasePrincipal,
  peer: BaseIdentity,
  envelope: Envelope,
  expected: {
    direction: Direction;
    purposes: readonly BasePurpose[];
    requestId?: string;
    now: number;
  },
) {
  const sender = await verifyBaseIdentity(peer, envelope.kid);
  const header = decodeProtectedHeader(envelope.ciphertext);
  if (
    header.alg !== exchange ||
    header.enc !== cipher ||
    !header.epk ||
    (header.epk as JWK).d ||
    Object.keys(header).some((key) => !["alg", "enc", "epk"].includes(key))
  )
    throw invalid();
  publicKey(header.epk);
  const { plaintext } = await compactDecrypt(
    envelope.ciphertext,
    await importJWK(self.privateKeys.encryption, exchange),
    { keyManagementAlgorithms: [exchange], contentEncryptionAlgorithms: [cipher] },
  );
  const { payload, protectedHeader } = await compactVerify(
    decoder.decode(plaintext),
    await importJWK(sender.keys.signing, signing),
    { algorithms: [signing] },
  );
  if (protectedHeader.typ !== "bottega-base+jws" || Object.keys(protectedHeader).length !== 2)
    throw invalid();
  const message = JSON.parse(decoder.decode(payload)) as {
    version: number;
    method: string;
    path: string;
    from: string;
    to: string;
    purpose: BasePurpose;
    direction: Direction;
    requestId: string;
    nonce: string;
    issued: number;
    expires: number;
    data: unknown;
  };
  if (
    message.version !== 1 ||
    message.method !== "POST" ||
    message.path !== basePath ||
    message.from !== sender.fingerprint ||
    message.to !== self.identity.fingerprint ||
    message.direction !== expected.direction ||
    !expected.purposes.includes(message.purpose) ||
    typeof message.requestId !== "string" ||
    !message.requestId ||
    message.requestId.length > 128 ||
    (expected.requestId !== undefined && message.requestId !== expected.requestId) ||
    typeof message.nonce !== "string" ||
    message.nonce.length !== 36 ||
    !Number.isSafeInteger(message.issued) ||
    message.issued > expected.now + maxClockLead ||
    message.expires !== message.issued + ttl ||
    message.expires <= expected.now
  )
    throw invalid();
  return message;
}
