/**
 * [INPUT]: The account token's verified login id and the linking client's device id.
 * [OUTPUT]: A login-scoped creator id and the corresponding account-visible sign-out target.
 * [POS]: Connect link metadata. This id never authenticates the device or grants access.
 * [PROTOCOL]: Update this header when making changes.
 */
const prefix = "connect:v1:";

export function linkCreator(deviceId: string | undefined, signInId: string | undefined) {
  // The reserved prefix can only be written by this relay after token verification.
  if (!deviceId || deviceId.startsWith(prefix)) return undefined;
  return signInId && /^[\w-]{43}$/.test(deviceId) ? prefix + signInId + ":" + deviceId : deviceId;
}

export function loginForLink(creator: string | null) {
  if (!creator?.startsWith(prefix)) return {};
  const [signInId, proofKeyThumbprint] = creator.slice(prefix.length).split(":");
  return signInId && proofKeyThumbprint ? { connectLogin: { signInId, proofKeyThumbprint } } : {};
}
