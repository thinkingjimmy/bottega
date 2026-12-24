import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Haptics from "expo-haptics";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "../../components/ui/Button";
import { useHandoffProject } from "./useHandoffProject";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { NativeStackScreenOptions } from "../../native/StackHeader";
import { useEnvironmentQuery } from "../../state/query";
import { threadHandoffEnvironment } from "../../state/threadHandoff";
import { useAtomCommand } from "../../state/use-atom-command";
import { threadHasQueuedMessages, useQueuedThreadKeys } from "../../state/use-thread-outbox";
// bottega: Delegate same-account inline Link-and-move and Connect settings empty state to Bottega helpers.
import {
  MobileConnectHandoffAccessPanel,
  MobileConnectHandoffCandidatesList,
  MobileConnectHandoffEmptyNotice,
  useMobileConnectHandoffLink,
} from "../apps/connect/MobileThreadHandoffConnectLink";

const TITLE = msg("Continue on another machine");

type HandoffTarget = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

/**
 * The linked machines a thread can move to. Picking one starts the move and closes the sheet;
 * the thread's own notice shows how it goes.
 */
export function ThreadHandoffSheet({ route }: StaticScreenProps<HandoffTarget>) {
  const { environmentId, threadId } = route.params;
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const targets = useEnvironmentQuery(
    threadHandoffEnvironment.options({ environmentId, input: { threadId } }),
  );
  const start = useAtomCommand(threadHandoffEnvironment.start, { reportFailure: false });
  const [picked, setPicked] = useState<EnvironmentId>();
  const [starting, setStarting] = useState<EnvironmentId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  // A message in the outbox exists only on this device, and a moved thread refuses it.
  const outboxWaiting = useQueuedThreadKeys().has(scopedThreadKey(environmentId, threadId));
  const close = () => navigation.goBack();

  const choose = async (target: EnvironmentId, projectId?: ProjectId) => {
    if (inFlight.current) return;
    inFlight.current = true;
    void Haptics.selectionAsync();
    setStarting(target);
    setError(null);
    const result = await start({
      environmentId,
      input: { threadId, environmentId: target, ...(projectId === undefined ? {} : { projectId }) },
    });
    inFlight.current = false;
    setStarting(null);
    if (result._tag === "Success") {
      // Dismissed meanwhile, a plain goBack would pop the screen underneath instead.
      if (navigation.isFocused()) close();
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const failure = squashAtomCommandFailure(result);
    setError(failure instanceof Error ? failure.message : gt`Could not move the thread.`);
  };

  const options = targets.data?.options ?? [];
  // bottega: Offer online connected same-account computers inline so Mobile handoff works without pre-linking.
  const handoffLink = useMobileConnectHandoffLink({
    sourceEnvironmentId: environmentId,
    optionsLoaded: targets.data !== null,
    existingOptionIds: new Set(options.map((option) => option.environmentId)),
    picked,
    onLinked: targets.refresh,
  });
  const busyId = starting ?? handoffLink.linkingId;
  const chosen =
    handoffLink.pickedLinkable === undefined
      ? options.find((option) => option.environmentId === picked)
      : undefined;
  const needsProject =
    handoffLink.toLink !== undefined || chosen?.projectSelectionRequired === true;
  const project = useHandoffProject(
    { environmentId, threadId },
    handoffLink.toLink?.environmentId ?? chosen?.environmentId,
    needsProject,
    busyId !== null || outboxWaiting,
    chosen?.projectChoices,
  );
  const shownError = error ?? handoffLink.linkError;

  const content = (
    <ScrollView
      className="flex-1"
      contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
      contentContainerClassName="px-5 pt-4"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
    >
      <Text className="pb-2 text-sm leading-normal text-foreground-secondary">
        <T>
          The thread moves with its conversation and its code, including commits you have not pushed
          and uncommitted changes. This copy becomes read-only.
        </T>
      </Text>
      {outboxWaiting ? (
        <Text accessibilityRole="alert" className="pt-2 text-sm text-danger-foreground">
          <T>A message is still waiting to send from this device. Send or discard it first.</T>
        </Text>
      ) : null}
      {targets.data === null ? (
        <Text className="pt-4 text-sm text-foreground-muted">
          {targets.error ?? gt`Asking linked machines…`}
        </Text>
      ) : options.length === 0 && handoffLink.linkable.length === 0 ? (
        // bottega: Link empty handoff sheet to Bottega Connect when Environments page is hidden.
        <MobileConnectHandoffEmptyNotice />
      ) : (
        <>
          {options.map((option) => {
            const disabled =
              (option.reason !== null && !option.projectSelectionRequired) ||
              busyId !== null ||
              outboxWaiting;
            return (
              <Pressable
                key={option.environmentId}
                accessibilityRole="button"
                accessibilityState={{ disabled, busy: starting === option.environmentId }}
                disabled={disabled}
                onPress={() => {
                  setError(null);
                  handoffLink.setLinkError(null);
                  if (option.projectSelectionRequired) setPicked(option.environmentId);
                  else void choose(option.environmentId);
                }}
                className="border-b border-border py-3.5 active:opacity-70 disabled:opacity-50"
              >
                <Text className="text-base font-t3-bold text-foreground">
                  {starting === option.environmentId
                    ? gt`Moving to ${{ machine: option.label }}…`
                    : option.label}
                </Text>
                {option.reason === null ? null : (
                  <Text className="text-xs text-foreground-muted">{option.reason}</Text>
                )}
              </Pressable>
            );
          })}
          {/* bottega: Offer unlinked same-account Connect computers inline. */}
          <MobileConnectHandoffCandidatesList
            machines={handoffLink.linkable}
            picked={picked}
            busyId={handoffLink.linkingId}
            disabled={busyId !== null || outboxWaiting}
            onPick={(targetId) => {
              setError(null);
              handoffLink.setLinkError(null);
              setPicked(targetId);
            }}
          />
        </>
      )}
      {/* bottega: Inline permission chooser for unlinked same-account computers. */}
      <MobileConnectHandoffAccessPanel
        pickedLinkable={handoffLink.pickedLinkable}
        mayLinkPicked={handoffLink.mayLinkPicked}
        access={handoffLink.access}
        disabled={busyId !== null}
        onChangeAccess={handoffLink.setAccess}
      />
      {project.picker}
      {handoffLink.toLink !== undefined && (project.clone || project.projectId) ? (
        <View className="pt-4">
          <Button
            label={project.clone ? gt`Add project and move` : gt`Link and move`}
            tone="primary"
            loading={busyId === handoffLink.toLink.environmentId}
            disabled={busyId !== null || outboxWaiting}
            onPress={() => {
              const target = handoffLink.toLink;
              if (!target) return;
              // bottega: Link same-account computer first, then start the move.
              void handoffLink.linkBeforeMove(target).then((ok) => {
                if (!ok || threadHasQueuedMessages(scopedThreadKey(environmentId, threadId)))
                  return;
                if (project.clone) project.clone();
                else void choose(target.environmentId, project.projectId);
              });
            }}
          />
        </View>
      ) : needsProject && chosen !== undefined && (project.clone || project.projectId) ? (
        <View className="pt-4">
          <Button
            label={project.clone ? gt`Add project and move` : gt`Move`}
            tone="primary"
            loading={starting === chosen.environmentId}
            disabled={busyId !== null || outboxWaiting}
            onPress={() => {
              if (project.clone) project.clone();
              else void choose(chosen.environmentId, project.projectId);
            }}
          />
        </View>
      ) : null}
      {shownError === null ? null : (
        <Text accessibilityRole="alert" className="pt-3 text-sm text-danger-foreground">
          {shownError}
        </Text>
      )}
    </ScrollView>
  );

  if (Platform.OS === "ios") {
    return (
      <View collapsable={false} className="flex-1 bg-sheet">
        <SheetHeader presentation="native" title={m(TITLE)} onClose={close} />
        {content}
      </View>
    );
  }

  return (
    <View collapsable={false} className="flex-1 bg-header">
      <NativeStackScreenOptions options={{ sheetCornerRadius: 28 }} />
      <AppBar sheet title={m(TITLE)} hideBottomBorder onBack={close} />
      <ScreenContent>{content}</ScreenContent>
    </View>
  );
}
