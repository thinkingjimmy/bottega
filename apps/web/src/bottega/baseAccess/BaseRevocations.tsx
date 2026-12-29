/**
 * [INPUT]: Available computers and this browser's persistent revocation queue.
 * [OUTPUT]: Replays previously requested revocations only for the same verified account.
 * [POS]: Mounted outside conversation routes to survive navigation and reconnects.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useConnectedEnvironmentIds } from "~/state/environments";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { syncRevocations } from "@t3tools/client-runtime/bottega/base-management";
import { useEffect } from "react";
import { baseClient, webBaseStore } from "./client";
export function BaseRevocations() {
  const hosts = JSON.stringify(useConnectedEnvironmentIds());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Retry durable revocations on reconnect or window activation.
  useEffect(() => {
    const sync = () => {
      if (document.hidden) return;
      for (const host of JSON.parse(hosts) as string[])
        void syncRevocations(webBaseStore, host, (id) => baseClient(EnvironmentId.make(id))).catch(
          () => {},
        );
    };
    sync();
    const timer = setInterval(sync, 60_000);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [hosts]);
  return null;
}
