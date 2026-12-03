/**
 * [INPUT]: The bundled ffi-rs binding and the macOS Security framework.
 * [OUTPUT]: Quiet Keychain access for Electron and scoped consent for an explicit browser import.
 * [POS]: Synchronous main-process policy shared by startup and credential storage.
 * [PROTOCOL]: Update this header when making changes.
 */
// @effect-diagnostics nodeBuiltinImport:off -- Keychain policy must be set before the Electron and Effect runtimes start.
import * as NodeModule from "node:module";

// oxlint-disable-next-line t3code/no-global-process-runtime -- Electron needs this policy before the Effect runtime starts.
const isMac = process.platform === "darwin";
let security: ReturnType<typeof openSecurity> | undefined;
let browserImports = 0;

function openSecurity() {
  const { DataType, define, open } = NodeModule.createRequire(import.meta.url)(
    "ffi-rs",
  ) as typeof import("ffi-rs");
  const library = "bottega-keychain";
  open({ library, path: "/System/Library/Frameworks/Security.framework/Security" });
  return define({
    SecKeychainSetUserInteractionAllowed: {
      library,
      retType: DataType.I32,
      paramsType: [DataType.U8],
    },
    SecKeychainGetUserInteractionAllowed: {
      library,
      retType: DataType.I32,
      paramsType: [DataType.U8Array],
    },
  });
}

function setInteraction(allowed: boolean) {
  try {
    const api = (security ??= openSecurity());
    const actual = Buffer.alloc(1, Number(!allowed));
    return (
      api.SecKeychainSetUserInteractionAllowed([Number(allowed)]) === 0 &&
      api.SecKeychainGetUserInteractionAllowed([actual]) === 0 &&
      actual[0] === Number(allowed)
    );
  } catch {
    return false;
  }
}

export function useQuietKeychain() {
  return !isMac || (browserImports === 0 && setInteraction(false));
}

export async function withBrowserImportConsent<T>(read: () => Promise<T>): Promise<T> {
  if (!isMac) return read();
  if (browserImports === 0 && !setInteraction(true)) {
    setInteraction(false);
    throw new Error("Keychain consent is unavailable.");
  }
  browserImports++;
  try {
    return await read();
  } finally {
    if (--browserImports === 0) setInteraction(false);
  }
}
