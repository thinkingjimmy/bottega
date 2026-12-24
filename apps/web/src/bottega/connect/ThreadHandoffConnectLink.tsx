/**
 * [INPUT]: Source environment ID, existing handoff target options, Connect discovery state, and link/mint commands.
 * [OUTPUT]: Shared Web Connect same-account scope hook, linkable machine filter, zero-code inline Link-and-move hook, and Connect handoff access/empty controls.
 * [POS]: Bottega-owned Connect linking and handoff UI helpers so inherited handoff dialogs and timeline cards stay minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  connectHandoffLinkCandidates,
  connectLinkFailureMessage,
  filterLinkableMachinesForConnect,
  mintAndLinkPeer,
  type SameAccountConnectScope,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import { HANDOFF_LINK_DEFAULT_ACCESS } from "@t3tools/client-runtime/handoff-request";
import type { LinkableMachine } from "@t3tools/client-runtime/link-request";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { AuthAccessWriteScope, type AuthMcpClientAccess } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { useRef, useState } from "react";

import { useCloudLinkState } from "~/cloud/cloudLinkState";
import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { LinkAccessPicker } from "~/components/settings/LinkAccessPicker";
import { Radio } from "~/components/ui/radio-group";
import { usePrimaryEnvironmentId, useRetainedRelayEnvironments } from "~/state/environments";
import { peerLinkEnvironment, useLinkableMachines } from "~/state/peerLinks";
import { mintPairingCodeOn } from "~/state/peerPairingCode";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

/**
 * Resolves the signed-in Bottega Connect account membership scope without requiring Clerk context.
 */
export function useConnectSameAccountScope(): SameAccountConnectScope {
  const primaryId = usePrimaryEnvironmentId();
  const connect = useRetainedRelayEnvironments();
  const accountId = useAtomValue(managedRelaySessionAtom)?.accountId ?? null;
  const primaryCloudLink = useCloudLinkState(primaryId).data;
  const primarySameAccountId =
    primaryId !== null &&
    primaryCloudLink?.linked === true &&
    !primaryCloudLink.linkRevoked &&
    accountId !== null &&
    primaryCloudLink.cloudUserId === accountId
      ? primaryId
      : null;
  return { connect, primarySameAccountId };
}

/**
 * Linkable machines filtered by same-account Connect eligibility when non-account pairing is hidden,
 * while always preserving existing links.
 */
export function useConnectLinkableMachines(
  sourceEnvironmentId: EnvironmentId,
  enabled: boolean,
): ReadonlyArray<LinkableMachine> {
  const machines = useLinkableMachines(sourceEnvironmentId, enabled);
  const scope = useConnectSameAccountScope();
  return filterLinkableMachinesForConnect({
    sourceEnvironmentId,
    machines,
    scope,
  });
}

/**
 * Zero-code inline Link-and-move state and action for Web ThreadHandoffDialog.
 */
export function useConnectHandoffLink(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly optionsLoaded: boolean;
  readonly existingOptionIds: ReadonlySet<EnvironmentId>;
  readonly onLinked: () => void;
}) {
  const m = useMessages();
  const scope = useConnectSameAccountScope();
  const linkCommand = useAtomCommand(peerLinkEnvironment.link, {
    // The failure cause holds the request and its one-time code; keep it out of the console.
    reportFailure: false,
    reportDefect: false,
  });
  const [access, setAccess] = useState<AuthMcpClientAccess>(HANDOFF_LINK_DEFAULT_ACCESS);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const candidates = connectHandoffLinkCandidates({
    sourceEnvironmentId: input.sourceEnvironmentId,
    machines: useLinkableMachines(input.sourceEnvironmentId, true),
    scope,
  });
  const mayLink = useEnvironmentsWithScope(candidates, AuthAccessWriteScope);
  const mayLinkHere = useAtomValue(
    peerLinkEnvironment.link.permissionAtom(input.sourceEnvironmentId),
  );
  const linkable = candidates.filter(
    (machine) =>
      input.optionsLoaded &&
      mayLinkHere &&
      mayLink.has(machine.environmentId) &&
      !input.existingOptionIds.has(machine.environmentId),
  );

  const linkBeforeMove = async (machine: LinkableMachine): Promise<boolean> => {
    if (inFlight.current || machine.urls.length === 0) return false;
    inFlight.current = true;
    setLinking(true);
    setLinkError(null);
    const outcome = await mintAndLinkPeer({
      sourceEnvironmentId: input.sourceEnvironmentId,
      targetEnvironmentId: machine.environmentId,
      targetLabel: machine.label,
      urls: machine.urls,
      access,
      mintPairingCode: mintPairingCodeOn,
      linkPeer: linkCommand,
    }).finally(() => {
      inFlight.current = false;
      setLinking(false);
    });
    if (!outcome.ok) {
      if (!outcome.interrupted) {
        setLinkError(connectLinkFailureMessage(outcome.failure, m));
      }
      return false;
    }
    input.onLinked();
    return true;
  };

  return {
    linkable,
    access,
    setAccess,
    linking,
    linkError,
    setLinkError,
    linkBeforeMove,
  };
}

export function ConnectHandoffRadioOptions({
  machines,
}: {
  readonly machines: ReadonlyArray<LinkableMachine>;
}) {
  return (
    <>
      {machines.map((machine) => (
        <label
          key={machine.environmentId}
          className="flex items-start gap-2.5 text-sm has-data-disabled:text-muted-foreground"
        >
          <Radio className="mt-0.5" value={machine.environmentId} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <EnvironmentMachineIcon kind={machine.machine} className="size-3.5 shrink-0" />
              <span className="truncate">
                <Var>{machine.label}</Var>
              </span>
            </span>
            <span className="text-muted-foreground text-xs">
              <T>Not linked yet</T>
            </span>
          </span>
        </label>
      ))}
    </>
  );
}

export function ConnectHandoffAccessPanel({
  machineLabel,
  access,
  onChange,
  disabled,
}: {
  readonly machineLabel: string;
  readonly access: AuthMcpClientAccess;
  readonly onChange: (access: AuthMcpClientAccess) => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  return (
    <div className="mt-3 flex min-w-0 flex-col gap-2">
      <p className="text-muted-foreground text-xs">
        {isHidden("non-account-pairing")
          ? gt`This machine is not linked to ${{ machine: machineLabel }} yet. Moving the thread links them first. Choose what agents here may do there.`
          : gt`This machine is not linked to ${{ machine: machineLabel }} yet. Moving the thread links them first, with a code this device creates there. Choose what agents here may do there.`}
      </p>
      <LinkAccessPicker value={access} onChange={onChange} disabled={disabled} forWriting />
    </div>
  );
}

export function ConnectHandoffEmptyNotice({ onClose }: { readonly onClose: () => void }) {
  const gt = useGT();
  return (
    <p className="text-muted-foreground text-sm">
      {isHidden("environments-page") ? (
        <>
          {gt`No other computers are ready for handoff yet.`}{" "}
          <Link to="/settings/access" className="underline" onClick={onClose}>
            {gt`Manage computers in Connect`}
          </Link>
        </>
      ) : (
        <>
          {gt`This machine has no linked machines.`}{" "}
          <Link to="/settings/connections" className="underline" onClick={onClose}>
            {gt`Link one in Settings`}
          </Link>
        </>
      )}
    </p>
  );
}
