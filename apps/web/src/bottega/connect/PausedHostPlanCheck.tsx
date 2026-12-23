/**
 * [INPUT]: This computer's link state, the relay's sign-in, the primary environment, the window's path, and the plan store's screen check.
 * [OUTPUT]: PausedHostPlanCheck: nothing visible. While this computer is paused, its server is told to check the plan when the app starts or learns of the pause, and each time the window comes back, so the computer returns at once instead of at its own timer — also when the computer the buyer kept is this one and nobody opens the Connect page. The window return first reads the link state again, because a cached reading can be weeks old.
 * [POS]: Bottega Connect plans: the always-mounted piece of the plan check, mounted in routes/__root.tsx. The Connect page's own check (useHostPlanCheck) reads the plan and asks for the ended plan too; this one never reads the plan, and the store's 10-second limit merges the two.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";

import { isRemoteControlPaused } from "~/bottega/access/remoteControlState";
import { isAppWindowPath } from "~/bottega/apps/routes/appWindowPath";
import { useCloudLinkState } from "~/cloud/cloudLinkState";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { connectPlanStore } from "./connectPlanStore";
import { resolvePausedHostCheck } from "./pausedHostPlanCheck.logic";

export function PausedHostPlanCheck() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const primaryId = usePrimaryEnvironmentId();
  const linkState = useCloudLinkState(primaryId);
  const session = useAtomValue(managedRelaySessionAtom);
  const input = {
    paused: isRemoteControlPaused(linkState.data),
    signedIn: session !== null,
    hasPrimaryComputer: primaryId !== null,
    appWindow: isAppWindowPath(pathname),
  };
  // What the gate evaluated to at the last reading, so one pause asks once.
  const before = useRef<boolean | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells this computer's server to check the plan once when the pause arrives: the mount, or the first reading that says so.
  useEffect(() => {
    if (resolvePausedHostCheck({ event: "reading", ...input, before: before.current }).ask) {
      connectPlanStore.checkHostPlan();
    }
    before.current = input.paused && input.signedIn && input.hasPrimaryComputer && !input.appWindow;
  });

  const onReturn = useEffectEvent(() => {
    // The reading can be weeks old in an app that stays open: read it again on every return,
    // and ask at once when the last one already said paused.
    const decision = resolvePausedHostCheck({ event: "return", ...input, before: before.current });
    if (decision.refresh) linkState.refresh();
    if (decision.ask) connectPlanStore.checkHostPlan();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells this computer's server to check the plan each time the window comes back while the computer is paused.
  useEffect(() => subscribeDocumentReturn(onReturn), []);
  return null;
}
