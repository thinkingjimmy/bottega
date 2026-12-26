/**
 * [INPUT]: Selected online MobileConnectComputer and sibling Connect computers.
 * [OUTPUT]: Native mobile SettingsSection for turning cross-computer agent handoff & delegation on, tuning access levels, reconciling receiver session state, or revoking active grants with zero pairing codes.
 * [POS]: Rendered inside MobileConnectComputerSheet when the selected computer is online and supports linked delegation.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  connectLinkFailureMessage,
  delegationHealth,
  delegationIssueLabel,
  delegationRouteUpdate,
  previousGrantWarning,
  countUnattributedPeerLinkBotSessionsFromSnapshot,
  extractIncomingPeerLinkSessionsFromSnapshot,
  isReceiverRevocationConfirmed,
  isSameAccountConnectEnvironment,
  mintAndLinkPeer,
  revokePeerLinkSessionsWithFallback,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import {
  offersLinkedEnvironments,
  type LinkableMachine,
} from "@t3tools/client-runtime/link-request";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  type AuthMcpClientAccess,
} from "@t3tools/contracts/auth";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import * as Dialog from "../../../components/ui/Dialog";
import { ListChoiceRow } from "../../../components/ui/ListChoiceRow";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { RowPressable } from "../../../components/ui/RowPressable";
import { appAtomRegistry } from "../../../state/atom-registry";
import { AppText as Text } from "../../../components/ui/AppText";
import { authEnvironment } from "../../../state/auth";
import { peerLinkEnvironment, useLinkableMachines } from "../../../state/peerLinks";
import { mintPairingCodeOn } from "../../../state/peerPairingCode";
import { useEnvironmentQuery } from "../../../state/query";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../settings/components/SettingsSwitchRow";
import { LINK_ACCESS_CHOICES } from "../../threads/LinkRequestCard";
import type { MobileConnectComputer } from "./mobileConnect.logic";
import { useMobileConnectSameAccountScope } from "./mobileConnectSameAccount";

const DEFAULT_DELEGATION_ACCESS: AuthMcpClientAccess = "approval-required";

interface MobileDelegationTarget {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly online: boolean;
  readonly link: PeerLinkSummary | null;
}

function MobileDelegationTargetRow({
  sourceEnvironmentId,
  target,
  machine,
  separated,
  now,
  canWriteHere,
  canEnableTarget,
  busyId,
  expanded,
  accessLabelFor,
  onToggleExpand,
  onRetry,
  retrying,
  onLink,
  onUnlink,
}: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly target: MobileDelegationTarget;
  readonly machine: LinkableMachine | undefined;
  readonly separated: boolean;
  readonly now: DateTime.Utc;
  readonly canWriteHere: boolean;
  readonly canEnableTarget: boolean;
  readonly busyId: EnvironmentId | null;
  readonly expanded: boolean;
  readonly accessLabelFor: (access: AuthMcpClientAccess) => string;
  readonly onToggleExpand: () => void;
  readonly onRetry: () => void;
  readonly retrying: boolean;
  readonly onLink: (target: MobileDelegationTarget, access: AuthMcpClientAccess) => Promise<void>;
  readonly onUnlink: (
    target: MobileDelegationTarget,
    receiver: {
      readonly sessionsLoaded: boolean;
      readonly sessionIds: ReadonlyArray<AuthSessionId>;
      readonly unattributedBotSessionCount: number | undefined;
    },
  ) => Promise<void>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canReadTarget = useEnvironmentScope(target.environmentId, AuthAccessReadScope);
  const targetAccessQuery = useEnvironmentQuery(
    machine?.connected && canReadTarget
      ? authEnvironment.accessChanges({ environmentId: target.environmentId, input: null })
      : null,
  );
  const targetSnapshot =
    targetAccessQuery.data?.type === "snapshot" ? targetAccessQuery.data.payload : null;
  const receiverSessionsLoaded = targetSnapshot !== null;
  const receiverSessionIds =
    targetSnapshot !== null
      ? (extractIncomingPeerLinkSessionsFromSnapshot(targetSnapshot).get(sourceEnvironmentId) ?? [])
      : [];
  const receiverUnattributedBotSessionCount =
    targetSnapshot !== null
      ? countUnattributedPeerLinkBotSessionsFromSnapshot(targetSnapshot)
      : undefined;

  const isLinked = target.link !== null;
  const isBusy = busyId === target.environmentId;
  const health = target.link ? delegationHealth(target.link, now) : null;
  const healthLabel = (() => {
    if (!health) return "";
    switch (health.kind) {
      case "expired":
        return gt`Expired`;
      case "unreachable":
        return gt`Not answering right now`;
      case "failing":
        return gt`Needs attention`;
      case "ready":
        return gt`Ready`;
      case "expiring":
        return gt`Expiring soon`;
      default:
        return delegationIssueLabel(health.kind, messages);
    }
  })();

  const subtitle = target.link
    ? `${healthLabel} · ${accessLabelFor(target.link.access)}`
    : canEnableTarget
      ? gt`Turn on to delegate tasks and move chats.`
      : gt`Bring this computer online to turn this on.`;

  return (
    <View>
      <SettingsSwitchRow
        label={target.name}
        subtitle={
          health?.revocationPending ? `${subtitle} · ${messages(previousGrantWarning)}` : subtitle
        }
        separated={separated}
        value={isLinked}
        disabled={busyId !== null || (isLinked ? !canWriteHere : !canEnableTarget)}
        onValueChange={(nextValue) => {
          if (nextValue) {
            void onLink(target, target.link?.access ?? DEFAULT_DELEGATION_ACCESS);
          } else {
            void onUnlink(target, {
              sessionsLoaded: receiverSessionsLoaded,
              sessionIds: receiverSessionIds,
              unattributedBotSessionCount: receiverUnattributedBotSessionCount,
            });
          }
        }}
      />

      {health?.canRetry && canWriteHere ? (
        <View className="px-4 pt-1 pb-3">
          <Button
            label={gt`Retry connection`}
            tone="secondary"
            size="compact"
            disabled={busyId !== null || retrying}
            loading={retrying}
            onPress={onRetry}
          />
        </View>
      ) : null}
      {target.link && canEnableTarget && health?.canRenew ? (
        <View className="px-4 pt-1 pb-3">
          <Button
            label={gt`Authorize again`}
            tone="secondary"
            size="compact"
            loading={isBusy}
            disabled={busyId !== null}
            onPress={() => void onLink(target, target.link!.access)}
          />
        </View>
      ) : null}
      {target.link &&
      canEnableTarget &&
      (health?.kind === "ready" || health?.kind === "expiring") ? (
        <>
          <RowPressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            disabled={busyId !== null}
            onPress={onToggleExpand}
            className="bg-grouped-card"
          >
            <ListRowLayout
              label={gt`What agents may do`}
              detail={accessLabelFor(target.link.access)}
              separated
              accessory={
                <SymbolView
                  name={expanded ? "chevron.up" : "chevron.down"}
                  size={14}
                  tintColorClassName="accent-chevron"
                  type="monochrome"
                  weight="semibold"
                />
              }
            />
          </RowPressable>

          {expanded ? (
            <View className="bg-grouped-card pb-2">
              {LINK_ACCESS_CHOICES.map((choice) => (
                <ListChoiceRow
                  key={choice.access}
                  label={messages(choice.label)}
                  description={messages(choice.description)}
                  selected={choice.access === target.link?.access}
                  separated
                  disabled={busyId !== null}
                  onPress={() => {
                    if (choice.access !== target.link?.access) {
                      void onLink(target, choice.access);
                    }
                  }}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

export function MobileConnectDelegationSection({
  computer,
  otherComputers,
}: {
  readonly computer: MobileConnectComputer;
  readonly otherComputers: ReadonlyArray<MobileConnectComputer>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const offersLinks =
    computer.status === "online" && offersLinkedEnvironments(computer.environment?.serverConfig);
  const canReadHere = useEnvironmentScope(computer.environmentId, AuthAccessReadScope);
  const canWriteHere = useEnvironmentScope(computer.environmentId, AuthAccessWriteScope);
  const enabled = offersLinks && canReadHere;

  const linksQuery = useEnvironmentQuery(
    enabled ? peerLinkEnvironment.list({ environmentId: computer.environmentId, input: {} }) : null,
  );
  const selfAccessQuery = useEnvironmentQuery(
    computer.status === "online" && canReadHere
      ? authEnvironment.accessChanges({ environmentId: computer.environmentId, input: null })
      : null,
  );
  const linkable = useLinkableMachines(computer.environmentId, enabled);
  const linkableById = useMemo(
    () => new Map(linkable.map((machine) => [machine.environmentId, machine])),
    [linkable],
  );
  const writableTargetIds = useEnvironmentsWithScope(linkable, AuthAccessWriteScope);
  const sameAccountScope = useMobileConnectSameAccountScope();
  const enforceSameAccount = isHidden("non-account-pairing");
  const sourceSameAccount =
    !enforceSameAccount ||
    isSameAccountConnectEnvironment(computer.environmentId, sameAccountScope);

  const updatePeerRoutes = useAtomCommand(peerLinkEnvironment.updateRoutes, {
    reportFailure: false,
  });
  const routeUpdates = (linksQuery.data?.links ?? []).flatMap((link) => {
    const machine = linkableById.get(link.environmentId);
    const update = delegationRouteUpdate({
      sourceEnvironmentId: computer.environmentId,
      link,
      scope: sameAccountScope,
      canManage:
        enabled &&
        canWriteHere &&
        machine?.connected === true &&
        writableTargetIds.has(link.environmentId),
      reportedUrls: machine?.reportedUrls,
    });
    return update ? [{ environmentId: computer.environmentId, input: update }] : [];
  });
  const routeUpdatesKey = routeUpdates.length ? JSON.stringify(routeUpdates) : null;
  const refreshRoutes = useEffectEvent(() => {
    for (const update of routeUpdates) void updatePeerRoutes(update);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize newly advertised addresses with the granting computer once per revision.
  useEffect(() => {
    if (routeUpdatesKey !== null) refreshRoutes();
  }, [routeUpdatesKey]);
  const linkCommand = useAtomCommand(peerLinkEnvironment.link, {
    // The failure cause holds the request and its one-time code; keep it out of the logs.
    reportFailure: false,
    reportDefect: false,
  });
  const unlinkCommand = useAtomCommand(peerLinkEnvironment.unlink, {
    reportFailure: false,
  });
  const revokePeerLinkSessions = useAtomCommand(authEnvironment.revokePeerLinkSessions, {
    reportFailure: false,
  });
  const revokeClient = useAtomCommand(authEnvironment.revokeClient, {
    reportFailure: false,
  });

  const [busyId, setBusyId] = useState<EnvironmentId | null>(null);
  const [expandedId, setExpandedId] = useState<EnvironmentId | null>(null);

  const selfSnapshot =
    selfAccessQuery.data?.type === "snapshot" ? selfAccessQuery.data.payload : null;
  const incomingSessionsOnSelf = extractIncomingPeerLinkSessionsFromSnapshot(selfSnapshot);
  const selfUnattributedBotSessionCount =
    selfSnapshot !== null
      ? countUnattributedPeerLinkBotSessionsFromSnapshot(selfSnapshot)
      : undefined;

  if (!enabled && incomingSessionsOnSelf.size === 0) return null;

  const links = linksQuery.data?.links ?? [];
  const linksById = new Map(links.map((link) => [link.environmentId, link]));
  const otherById = new Map(otherComputers.map((item) => [item.environmentId, item]));
  const targets: MobileDelegationTarget[] = enabled
    ? otherComputers
        .filter((candidate) => candidate.environmentId !== computer.environmentId)
        .map((candidate) => ({
          environmentId: candidate.environmentId,
          name: candidate.name,
          online: candidate.status === "online",
          link: linksById.get(candidate.environmentId) ?? null,
        }))
    : [];
  const seenIds = new Set(targets.map((target) => target.environmentId));
  for (const link of links) {
    if (!seenIds.has(link.environmentId)) {
      targets.push({
        environmentId: link.environmentId,
        name: link.label,
        online: false,
        link,
      });
    }
  }

  const incomingRows: Array<{
    readonly sourceId: EnvironmentId;
    readonly sourceName: string;
    readonly sessionIds: ReadonlyArray<AuthSessionId>;
  }> = [];
  for (const [sourceId, sessionIds] of incomingSessionsOnSelf) {
    if (sessionIds.length === 0 || sourceId === computer.environmentId) continue;
    incomingRows.push({
      sourceId,
      sourceName: otherById.get(sourceId)?.name ?? sourceId,
      sessionIds,
    });
  }

  const pending = linksQuery.data?.pendingRevocations ?? [];
  if (targets.length === 0 && incomingRows.length === 0 && !pending.length) return null;

  const now = DateTime.nowUnsafe();

  const accessLabelFor = (access: AuthMcpClientAccess): string => {
    const choice = LINK_ACCESS_CHOICES.find((item) => item.access === access);
    return choice ? messages(choice.label) : access;
  };

  const runRevokePeerLinkSessions = async (
    hostEnvId: EnvironmentId,
    sourceEnvId: EnvironmentId,
  ): Promise<
    | { readonly ok: true; readonly unattributedRemaining?: number }
    | { readonly ok: false; readonly failure: unknown }
  > => {
    const res = await revokePeerLinkSessions({
      environmentId: hostEnvId,
      input: { environmentId: sourceEnvId },
    });
    if (AsyncResult.isSuccess(res)) {
      return {
        ok: true,
        ...(res.value.unattributedRemaining !== undefined
          ? { unattributedRemaining: res.value.unattributedRemaining }
          : {}),
      };
    }
    return { ok: false, failure: squashAtomCommandFailure(res) };
  };

  const runRevokeClientSession = async (
    hostEnvId: EnvironmentId,
    sessionId: AuthSessionId,
  ): Promise<boolean> =>
    AsyncResult.isSuccess(await revokeClient({ environmentId: hostEnvId, input: { sessionId } }));

  const handleLink = async (
    target: MobileDelegationTarget,
    access: AuthMcpClientAccess,
  ): Promise<void> => {
    if (busyId !== null) return;
    const machine = linkableById.get(target.environmentId);
    const urls = machine?.urls ?? [];
    if (urls.length === 0) {
      Dialog.alert(
        gt`Could not turn on agent delegation`,
        gt`Make sure both computers are online and try again.`,
      );
      return;
    }
    setBusyId(target.environmentId);
    const run = async () => {
      const outcome = await mintAndLinkPeer({
        sourceEnvironmentId: computer.environmentId,
        targetEnvironmentId: target.environmentId,
        targetLabel: target.name,
        urls,
        access,
        mintPairingCode: mintPairingCodeOn,
        linkPeer: linkCommand,
      });
      if (!outcome.ok) {
        if (!outcome.interrupted) {
          Dialog.alert(
            gt`Could not turn on agent delegation`,
            connectLinkFailureMessage(outcome.failure, messages),
          );
        }
        return;
      }
      if (outcome.link.previousRevoked === false) {
        Dialog.alert(
          gt`Agent permissions updated, with incomplete cleanup`,
          gt`The previous permission could not be ended on ${{ device: target.name }}.`,
        );
      }
    };
    await run().finally(() => setBusyId(null));
  };

  const handleUnlink = async (
    target: MobileDelegationTarget,
    receiver: {
      readonly sessionsLoaded: boolean;
      readonly sessionIds: ReadonlyArray<AuthSessionId>;
      readonly unattributedBotSessionCount: number | undefined;
    },
  ): Promise<void> => {
    if (busyId !== null) return;
    setBusyId(target.environmentId);
    const run = async () => {
      let anyFailed = false;
      let sourceRemoved = false;
      let sourceEndedThere = false;
      const result = await unlinkCommand({
        environmentId: computer.environmentId,
        input: { environmentId: target.environmentId },
      });
      if (result._tag === "Failure") {
        anyFailed = true;
      } else {
        sourceRemoved = result.value.removed;
        sourceEndedThere = result.value.endedThere === true;
      }
      const targetMachine = linkableById.get(target.environmentId);
      const canRevokeAtReceiver =
        targetMachine?.connected === true &&
        readEnvironmentScope(target.environmentId, AuthAccessWriteScope);
      if (canRevokeAtReceiver) {
        const receiverStatus = await revokePeerLinkSessionsWithFallback({
          receiverEnvironmentId: target.environmentId,
          sourceEnvironmentId: computer.environmentId,
          receiverSessionsLoaded: receiver.sessionsLoaded,
          fallbackSessionIds: receiver.sessionIds,
          ...(receiver.unattributedBotSessionCount !== undefined
            ? { unattributedBotSessionCount: receiver.unattributedBotSessionCount }
            : {}),
          revokePeerLinkSessionsOnHost: runRevokePeerLinkSessions,
          revokeClientSession: runRevokeClientSession,
        });
        if (
          !isReceiverRevocationConfirmed({
            status: receiverStatus,
            sourceEndedThere,
            sourceRemoved,
            receiverSessionsLoaded: receiver.sessionsLoaded,
            fallbackSessionCount: receiver.sessionIds.length,
            ...(receiver.unattributedBotSessionCount !== undefined
              ? { unattributedBotSessionCount: receiver.unattributedBotSessionCount }
              : {}),
          })
        ) {
          anyFailed = true;
        }
      } else if (
        (sourceRemoved && !sourceEndedThere) ||
        receiver.sessionIds.length > 1 ||
        (!sourceEndedThere && receiver.sessionIds.length > 0)
      ) {
        anyFailed = true;
      }
      if (anyFailed) {
        Dialog.alert(
          gt`Could not turn off agent delegation`,
          result._tag === "Failure" && !isAtomCommandInterrupted(result)
            ? connectLinkFailureMessage(squashAtomCommandFailure(result), messages)
            : gt`Try again in a moment.`,
        );
      } else if (expandedId === target.environmentId) {
        setExpandedId(null);
      }
    };
    await run().finally(() => setBusyId(null));
  };

  const handleRevokeIncoming = async (
    sourceId: EnvironmentId,
    sessionIds: ReadonlyArray<AuthSessionId>,
  ): Promise<void> => {
    if (busyId !== null) return;
    setBusyId(sourceId);
    const run = async () => {
      const receiverStatus = await revokePeerLinkSessionsWithFallback({
        receiverEnvironmentId: computer.environmentId,
        sourceEnvironmentId: sourceId,
        receiverSessionsLoaded: selfSnapshot !== null,
        fallbackSessionIds: sessionIds,
        ...(selfUnattributedBotSessionCount !== undefined
          ? { unattributedBotSessionCount: selfUnattributedBotSessionCount }
          : {}),
        revokePeerLinkSessionsOnHost: runRevokePeerLinkSessions,
        revokeClientSession: runRevokeClientSession,
      });
      if (
        !isReceiverRevocationConfirmed({
          status: receiverStatus,
          sourceEndedThere: false,
          sourceRemoved: false,
          receiverSessionsLoaded: selfSnapshot !== null,
          fallbackSessionCount: sessionIds.length,
          ...(selfUnattributedBotSessionCount !== undefined
            ? { unattributedBotSessionCount: selfUnattributedBotSessionCount }
            : {}),
        })
      ) {
        Dialog.alert(gt`Could not turn off agent delegation`, gt`Try again in a moment.`);
      }
    };
    await run().finally(() => setBusyId(null));
  };

  return (
    <SettingsSection
      title={gt`Agent handoff & delegation`}
      footer={gt`Let agents on ${{ computer: computer.name }} start tasks or continue chats on another computer without copying codes.`}
    >
      {pending.map((ref) => {
        const target = otherById.get(ref.environmentId)?.name ?? ref.environmentId;
        const source = computer.name;
        return (
          <View key={ref.sessionId} className="gap-2 p-4">
            <Text textRole="footnote">{gt`Delegation from ${{ source }} to ${{ target }} may still be active.`}</Text>
            <Button
              label={gt`Retry`}
              size="compact"
              disabled={
                !canWriteHere ||
                busyId !== null ||
                !readEnvironmentScope(ref.environmentId, AuthAccessWriteScope)
              }
              onPress={async () => {
                setBusyId(ref.environmentId);
                try {
                  if (
                    !(await peerLinkEnvironment.retryRevocation(
                      appAtomRegistry,
                      computer.environmentId,
                      ref,
                    ))
                  )
                    Dialog.alert(
                      gt`Could not turn off agent delegation`,
                      gt`Make sure both computers are online and try again.`,
                    );
                } finally {
                  setBusyId(null);
                }
              }}
            />
          </View>
        );
      })}
      {targets.map((target, index) => {
        const machine = linkableById.get(target.environmentId);
        const targetSameAccount =
          !enforceSameAccount ||
          isSameAccountConnectEnvironment(target.environmentId, sameAccountScope);
        const canEnableTarget =
          sourceSameAccount &&
          targetSameAccount &&
          canWriteHere &&
          machine !== undefined &&
          machine.connected &&
          machine.urls.length > 0 &&
          writableTargetIds.has(target.environmentId);

        return (
          <MobileDelegationTargetRow
            key={target.environmentId}
            sourceEnvironmentId={computer.environmentId}
            target={target}
            machine={machine}
            separated={index > 0}
            now={now}
            canWriteHere={canWriteHere}
            canEnableTarget={canEnableTarget}
            busyId={busyId}
            expanded={target.link !== null && expandedId === target.environmentId}
            accessLabelFor={accessLabelFor}
            onRetry={linksQuery.refresh}
            retrying={linksQuery.isPending}
            onToggleExpand={() =>
              setExpandedId((current) =>
                current === target.environmentId ? null : target.environmentId,
              )
            }
            onLink={handleLink}
            onUnlink={handleUnlink}
          />
        );
      })}

      {incomingRows.map((row, index) => (
        <SettingsSwitchRow
          key={`incoming:${row.sourceId}`}
          label={gt`Let agents on ${{ source: row.sourceName }} use ${{ target: computer.name }}`}
          subtitle={gt`Active`}
          separated={targets.length + index > 0}
          value
          disabled={busyId !== null || !canWriteHere}
          onValueChange={(nextValue) => {
            if (!nextValue) {
              void handleRevokeIncoming(row.sourceId, row.sessionIds);
            }
          }}
        />
      ))}
    </SettingsSection>
  );
}
