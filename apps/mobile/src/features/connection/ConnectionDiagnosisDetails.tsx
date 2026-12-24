import { T, useGT, useMessages } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  type ConnectionDiagnosis,
  connectionRoutes,
  hasRelayRoute,
  presentConnectionDiagnosis,
  type EnvironmentPresentation,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import Constants from "expo-constants";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { environmentCatalog } from "../../connection/catalog";
import { cn } from "../../lib/cn";
// bottega: Surface relay offline health status, live host versions, and compact diagnosis actions in Connect.
import { resolveDiagnosisServerVersion } from "@t3tools/client-runtime/bottega/connect-refusal";
import { ConnectionDiagnosisActions } from "../apps/connect/ConnectionDiagnosisActions";
import { relayEnvironmentDiscovery } from "../../state/relay";

const HOP_MARK = { ok: "✓", failed: "✕", unchecked: "–" } as const;

/** Same model as the web Settings row; null while connected, off, or not failed. */
export function useConnectionDiagnosis(
  environmentId: EnvironmentId,
  presentation: EnvironmentPresentation | null,
) {
  const messages = useMessages();
  const state = AsyncResult.getOrElse(
    useAtomValue(environmentCatalog.stateAtom(environmentId)),
    () => AVAILABLE_CONNECTION_STATE,
  );
  // bottega: Include relay discovery status so offline auto-added computers diagnose immediately.
  const relayStatus = useAtomValue(relayEnvironmentDiscovery.stateValueAtom).environments.get(
    environmentId,
  )?.status;
  if (presentation === null || !presentation.entry.enabled) return { diagnosis: null, state };
  const phase = presentation.connection.phase;
  if (phase === "connected" || phase === "unsupported") return { diagnosis: null, state };
  const hasRelay = hasRelayRoute(presentation.entry);
  const relayOnly = connectionRoutes(presentation.entry).length === 1 && hasRelay;
  const discoveredStatus = Option.getOrNull(relayStatus ?? Option.none());
  const diagnosis = presentConnectionDiagnosis(
    {
      hostLabel: presentation.entry.target.label,
      state,
      via: relayOnly ? "relay" : "direct",
      relayStatus: relayOnly ? discoveredStatus : null,
      clientVersion: Constants.expoConfig?.version,
      // bottega: Prefer live relay-discovered host version over stale cached serverConfig when disconnected.
      serverVersion: resolveDiagnosisServerVersion({
        cachedServerVersion: presentation.serverConfig?.environment.serverVersion,
        discoveredStatus,
        useDiscovered: hasRelay || state.lastFailure?.via === "relay",
      }),
    },
    messages,
  );
  return { diagnosis, state };
}

export function ConnectionDiagnosisDetails(props: {
  readonly hostLabel: string;
  readonly diagnosis: ConnectionDiagnosis;
}) {
  const gt = useGT();
  const { diagnosis } = props;
  return (
    <View className="gap-3">
      <View className="gap-0.5">
        {diagnosis.hops.map((hop) => (
          <Text
            key={hop.hop}
            className={cn(
              "text-sm",
              hop.result === "failed" ? "text-danger-foreground" : "text-foreground-muted",
            )}
          >
            {hop.result === "failed"
              ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Failed`
              : hop.result === "unchecked"
                ? gt`${{ mark: HOP_MARK[hop.result] }}  ${{ hop: hop.label }} · Not checked`
                : `${HOP_MARK[hop.result]}  ${hop.label}`}
          </Text>
        ))}
      </View>
      <View className="gap-0.5">
        <Text className="text-sm font-t3-bold text-foreground">
          <T>What to try</T>
        </Text>
        {diagnosis.steps.map((step, index) => (
          <Text key={step} className="text-sm text-foreground-muted">
            {`${index + 1}. ${step}`}
          </Text>
        ))}
      </View>
      <Text selectable className="font-mono text-xs text-foreground-muted">
        {diagnosis.facts.map(([label, value]) => `${label}: ${value}`).join("\n")}
      </Text>
      {/* bottega: Delegate diagnosis action layout to Bottega's compact horizontal row. */}
      <ConnectionDiagnosisActions hostLabel={props.hostLabel} diagnosis={diagnosis} />
    </View>
  );
}
