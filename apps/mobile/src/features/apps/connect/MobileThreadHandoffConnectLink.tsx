/**
 * [INPUT]: Mobile relay discovery state, linkable machines, handoff options, and navigation handle.
 * [OUTPUT]: Mobile Connect same-account scope hook, linkable machine filter, zero-code inline Link-and-move hook, and Connect handoff sheet sections.
 * [POS]: Bottega-owned Mobile Connect linking and handoff UI helpers so inherited Mobile thread sheets and cards stay minimal.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  connectHandoffLinkCandidates,
  connectLinkFailureMessage,
  filterLinkableMachinesForConnect,
  mintAndLinkPeer,
  type SameAccountConnectScope,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import { HANDOFF_LINK_DEFAULT_ACCESS } from "@t3tools/client-runtime/handoff-request";
import type { LinkableMachine } from "@t3tools/client-runtime/link-request";
import {
  AuthAccessWriteScope,
  type AuthMcpClientAccess,
  type EnvironmentId,
} from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Haptics from "expo-haptics";
import { T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { ListChoiceRow } from "../../../components/ui/ListChoiceRow";
import { peerLinkEnvironment, useLinkableMachines } from "../../../state/peerLinks";
import { mintPairingCodeOn } from "../../../state/peerPairingCode";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { useEnvironmentScope } from "../../../state/session";
import { useAtomCommand } from "../../../state/use-atom-command";
import { SettingsSection } from "../../settings/components/SettingsSection";
import { openSettings } from "../../settings/settings-navigation";
import { LINK_ACCESS_CHOICES } from "../../threads/LinkRequestCard";

/**
 * Resolves the signed-in Bottega Connect account membership scope on Mobile.
 */
export function useMobileConnectSameAccountScope(): SameAccountConnectScope {
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  return { connect: discovery.environments };
}

/**
 * Linkable machines filtered by same-account Connect eligibility when non-account pairing is hidden,
 * while always preserving existing links.
 */
export function useMobileConnectLinkableMachines(
  sourceEnvironmentId: EnvironmentId,
  enabled: boolean,
): ReadonlyArray<LinkableMachine> {
  const machines = useLinkableMachines(sourceEnvironmentId, enabled);
  const scope = useMobileConnectSameAccountScope();
  return filterLinkableMachinesForConnect({
    sourceEnvironmentId,
    machines,
    scope,
  });
}

/**
 * Zero-code inline Link-and-move state and action for Mobile ThreadHandoffSheet.
 */
export function useMobileConnectHandoffLink(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly optionsLoaded: boolean;
  readonly existingOptionIds: ReadonlySet<EnvironmentId>;
  readonly picked: EnvironmentId | undefined;
  readonly onLinked: () => void;
}) {
  const m = useMessages();
  const scope = useMobileConnectSameAccountScope();
  const linkCommand = useAtomCommand(peerLinkEnvironment.link, {
    // The failure cause holds the request and its one-time code; keep it out of the logs.
    reportFailure: false,
    reportDefect: false,
  });
  const [access, setAccess] = useState<AuthMcpClientAccess>(HANDOFF_LINK_DEFAULT_ACCESS);
  const [linkingId, setLinkingId] = useState<EnvironmentId | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const mayLinkHere = useAtomValue(
    peerLinkEnvironment.link.permissionAtom(input.sourceEnvironmentId),
  );
  const linkable = connectHandoffLinkCandidates({
    sourceEnvironmentId: input.sourceEnvironmentId,
    machines: useLinkableMachines(input.sourceEnvironmentId, true),
    scope,
  }).filter(
    (machine) =>
      input.optionsLoaded && mayLinkHere && !input.existingOptionIds.has(machine.environmentId),
  );
  const pickedLinkable = linkable.find((machine) => machine.environmentId === input.picked);
  const mayLinkPicked = useEnvironmentScope(
    pickedLinkable?.environmentId ?? null,
    AuthAccessWriteScope,
  );
  const toLink = mayLinkPicked ? pickedLinkable : undefined;

  const linkBeforeMove = async (machine: LinkableMachine): Promise<boolean> => {
    if (inFlight.current || machine.urls.length === 0) return false;
    inFlight.current = true;
    void Haptics.selectionAsync();
    setLinkingId(machine.environmentId);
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
      setLinkingId(null);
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
    pickedLinkable,
    mayLinkPicked,
    toLink,
    access,
    setAccess,
    linkingId,
    linkError,
    setLinkError,
    linkBeforeMove,
  };
}

export function MobileConnectHandoffEmptyNotice() {
  const gt = useGT();
  const navigation = useNavigation();
  return (
    <View className="gap-3 pt-4">
      <Text className="text-sm text-foreground-muted">
        {isHidden("environments-page") ? (
          <T>
            No other computers are ready for handoff yet. Sign in to Bottega on another computer or
            manage agent delegation in Connect.
          </T>
        ) : (
          <T>This machine has no linked machines. Link one in Settings on desktop or web.</T>
        )}
      </Text>
      {isHidden("environments-page") ? (
        <Button
          label={gt`Open Connect`}
          tone="secondary"
          onPress={() => openSettings(navigation, "SettingsEnvironments")}
        />
      ) : null}
    </View>
  );
}

export function MobileConnectHandoffCandidatesList({
  machines,
  picked,
  busyId,
  disabled,
  onPick,
}: {
  readonly machines: ReadonlyArray<LinkableMachine>;
  readonly picked: EnvironmentId | undefined;
  readonly busyId: EnvironmentId | null;
  readonly disabled: boolean;
  readonly onPick: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  return (
    <>
      {machines.map((machine) => (
        <Pressable
          key={machine.environmentId}
          accessibilityRole="button"
          accessibilityState={{
            disabled,
            busy: busyId === machine.environmentId,
            selected: picked === machine.environmentId,
          }}
          disabled={disabled}
          onPress={() => onPick(machine.environmentId)}
          className="border-b border-border py-3.5 active:opacity-70 disabled:opacity-50"
        >
          <Text className="text-base font-t3-bold text-foreground">
            {busyId === machine.environmentId
              ? gt`Linking ${{ machine: machine.label }}…`
              : machine.label}
          </Text>
          <Text className="text-xs text-foreground-muted">
            <T>Not linked yet</T>
          </Text>
        </Pressable>
      ))}
    </>
  );
}

export function MobileConnectHandoffAccessPanel({
  pickedLinkable,
  mayLinkPicked,
  access,
  disabled,
  onChangeAccess,
}: {
  readonly pickedLinkable: LinkableMachine | undefined;
  readonly mayLinkPicked: boolean;
  readonly access: AuthMcpClientAccess;
  readonly disabled: boolean;
  readonly onChangeAccess: (access: AuthMcpClientAccess) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  if (pickedLinkable === undefined) return null;
  if (!mayLinkPicked) {
    return (
      <Text className="pt-3 text-xs text-foreground-muted">
        {isHidden("environments-page")
          ? gt`This device may not create a link on ${{ machine: pickedLinkable.label }}. Turn on agent delegation in Connect on a device that can.`
          : gt`This device may not create a link on ${{ machine: pickedLinkable.label }}. Link it from Settings on a device that can.`}
      </Text>
    );
  }
  return (
    <View className="gap-3 pt-4">
      <Text className="text-xs text-foreground-muted">
        {isHidden("non-account-pairing")
          ? gt`This machine is not linked to ${{ machine: pickedLinkable.label }} yet. Moving the thread links them first. Choose what agents here may do there.`
          : gt`This machine is not linked to ${{ machine: pickedLinkable.label }} yet. Moving the thread links them first, with a code this device creates there. Choose what agents here may do there.`}
      </Text>
      <SettingsSection title={gt`What agents here may do there`}>
        {LINK_ACCESS_CHOICES.filter((choice) => choice.access !== "read-only").map(
          (choice, index) => (
            <ListChoiceRow
              key={choice.access}
              label={m(choice.label)}
              description={m(choice.description)}
              selected={choice.access === access}
              separated={index > 0}
              disabled={disabled}
              onPress={() => onChangeAccess(choice.access)}
            />
          ),
        )}
      </SettingsSection>
    </View>
  );
}
