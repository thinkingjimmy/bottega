/**
 * [INPUT]: Device connectivity and the state of the shared Connect sign-in.
 * [OUTPUT]: One global offline or account recovery notice that closes without a recovery toast.
 * [POS]: Mounted once at the application root. A background computer never triggers it.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useGT } from "gt-react";
import { useEffect } from "react";
import { retryClerkLoad } from "~/components/clerk/clerkLoadFailure";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useEnvironments } from "~/state/environments";
import { deviceConnectionNotice } from "./environmentConnectionToast.logic";

export function EnvironmentConnectionToastCoordinator() {
  const gt = useGT();
  const { isReady, networkStatus, environments } = useEnvironments();
  const notice = isReady ? deviceConnectionNotice(networkStatus, environments) : null;
  const title =
    notice === "offline" ? gt`This device is offline` : gt`Bottega Connect sign-in did not load.`;
  const reload = gt`Reload`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own one imperative toast for the lifetime of this device-wide condition
  useEffect(() => {
    if (notice === null) return;
    const id = toastManager.add(
      stackedThreadToast({
        type: "warning",
        title,
        timeout: 0,
        ...(notice === "sign-in"
          ? { actionProps: { children: reload, onClick: retryClerkLoad } }
          : {}),
        data: { hideCopyButton: true },
      }),
    );
    return () => {
      toastManager.close(id);
    };
  }, [notice, title, reload]);
  return null;
}
