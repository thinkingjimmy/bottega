/**
 * [INPUT]: The active App document mount and the host's grant renewal operation.
 * [OUTPUT]: Coalesces requests and ignores grants for a replaced document.
 * [POS]: Access renewal used by AppFrame.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppAccess } from "./appBridge";

export function createAppAccessRenewal() {
  let current: { mount: string | undefined; pending: Promise<AppAccess | undefined> } | undefined;

  return function renew(input: {
    readMount: () => string | undefined;
    request: (mount: string | undefined) => Promise<AppAccess | undefined>;
    apply: (access: AppAccess) => void;
  }) {
    const mount = input.readMount();
    if (current && current.mount === mount) return current.pending;

    const pending = input
      .request(mount)
      .then((access) => {
        if (!access || current?.pending !== pending || input.readMount() !== mount) return;
        input.apply(access);
        return access;
      })
      .catch(() => undefined)
      .finally(() => {
        if (current?.pending === pending) current = undefined;
      });
    current = { mount, pending };
    return pending;
  };
}
