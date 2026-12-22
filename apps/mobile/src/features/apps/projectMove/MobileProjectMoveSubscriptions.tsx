/**
 * [INPUT]: Connected mobile environments advertising `capabilities.projectMove` with direct read permission.
 * [OUTPUT]: Background subscription coordinator syncing live project move fences and moved-out notices into mobileProjectMoveStore.
 * [POS]: Mounted once in `apps/mobile/src/App.tsx` so already-open AppWebViews and thread screens react immediately to moves.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationReadScope, type EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef } from "react";

import { useEnvironments } from "../../../state/environments";
import { useEnvironmentsWithScope } from "../../../state/session";
import { mobileProjectMoveSubscribe } from "./mobileProjectMoveRpc";
import { syncMobileEnvironmentProjectMoveState } from "./mobileProjectMoveStore";

function EnvironmentMobileProjectMoveSubscriber({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const streamResult = useAtomValue(mobileProjectMoveSubscribe({ environmentId, input: {} }));
  const lastStateRef = useRef<unknown>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs stream-reduced move snapshots and events into the shared mobile project-move atom store
  useEffect(() => {
    if (!AsyncResult.isSuccess(streamResult)) return;
    if (lastStateRef.current === streamResult.value) return;
    lastStateRef.current = streamResult.value;
    syncMobileEnvironmentProjectMoveState(environmentId, streamResult.value);
  }, [environmentId, streamResult]);

  return null;
}

/**
 * Subscribes to `bottega.projectMove.subscribe` on every directly connected online computer
 * supporting project moves so open Base/App WebViews lock writes and threads show read-only state immediately.
 */
export function MobileProjectMoveSubscriptions() {
  const { environments } = useEnvironments();
  const readableEnvironmentIds = useEnvironmentsWithScope(environments, AuthOrchestrationReadScope);

  const subscribedEnvironmentIds = environments
    .filter(
      (env) =>
        env.entry.enabled &&
        env.connection.phase === "connected" &&
        env.serverConfig?.environment.capabilities.projectMove === true &&
        readableEnvironmentIds.has(env.environmentId),
    )
    .map((env) => env.environmentId);

  return (
    <>
      {subscribedEnvironmentIds.map((environmentId) => (
        <EnvironmentMobileProjectMoveSubscriber key={environmentId} environmentId={environmentId} />
      ))}
    </>
  );
}
