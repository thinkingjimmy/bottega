/**
 * [INPUT]: The signed-in Connect account, the relay's plan request, the saved dismissals, and the minute clock.
 * [OUTPUT]: One line inside the Connect screen's account card, "Your trial ends in 2 days." with its tomorrow and today forms, and a way to dismiss it that is remembered for the account.
 * [POS]: The only thing the phone says about a plan. It has no price, no button and no link: nothing is sold in the app. The plan is read when the Connect screen opens and when the app returns to the foreground, never on a timer, and not again once the relay answers that it does not bill.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useFocusEffect } from "@react-navigation/native";
import { ManagedRelay, managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useCallback } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../components/ui/AppText";
import { subscribeAppActive } from "../../../lib/appState";
import { useNowMinuteMs } from "../../../lib/clock";
import * as Runtime from "../../../lib/runtime";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { ListRowSeparator } from "../settings/ListRowSeparator";
import {
  createConnectPlanReader,
  resolveTrialEnding,
  type ConnectPlanReading,
} from "./connectTrialNotice.logic";

const connectPlanReadingAtom = Atom.make<ConnectPlanReading | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:connect-plan-reading"),
);

const readConnectPlan = createConnectPlanReader({
  accountId: () => appAtomRegistry.get(managedRelaySessionAtom)?.accountId ?? null,
  readPlan: () =>
    Runtime.runtime.runPromise(
      Effect.gen(function* () {
        const session = appAtomRegistry.get(managedRelaySessionAtom);
        const clerkToken = session === null ? null : yield* session.readClerkToken();
        if (!clerkToken) return null;
        const relay = yield* ManagedRelay.ManagedRelayClient;
        return yield* relay.getPlan({ clerkToken });
      }),
    ),
  publish: (reading) => appAtomRegistry.set(connectPlanReadingAtom, reading),
});

export function MobileConnectTrialNotice() {
  const gt = useGT();
  const accountId = useAtomValue(managedRelaySessionAtom)?.accountId ?? null;
  const reading = useAtomValue(connectPlanReadingAtom);
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const now = useNowMinuteMs();

  useFocusEffect(
    useCallback(() => {
      if (accountId === null) return;
      void readConnectPlan();
      return subscribeAppActive(() => void readConnectPlan());
    }, [accountId]),
  );

  // Until the saved dismissals are read, the line stays away: it must not flash for an
  // account that dismissed it.
  if (!AsyncResult.isSuccess(preferences) || accountId === null) return null;
  const ending = resolveTrialEnding({
    reading,
    accountId,
    dismissedAccountIds: preferences.value.dismissedConnectTrialNoticeAccounts ?? [],
    now,
  });
  if (ending === null) return null;

  return (
    <>
      <ListRowSeparator inset="content" />
      <View className="flex-row items-center justify-between gap-3 px-4 py-3">
        <Text textRole="footnote" className="min-w-0 flex-1 text-foreground-muted">
          {ending === "today"
            ? gt`Your trial ends today.`
            : ending === "tomorrow"
              ? gt`Your trial ends tomorrow.`
              : gt`Your trial ends in 2 days.`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Dismiss`}
          hitSlop={10}
          className="active:opacity-70"
          onPress={() =>
            void savePreferences({
              transform: (current) => ({
                dismissedConnectTrialNoticeAccounts: [
                  ...new Set([...(current.dismissedConnectTrialNoticeAccounts ?? []), accountId]),
                ],
              }),
            })
          }
        >
          <SymbolView
            name="xmark"
            size={12}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
            weight="semibold"
          />
        </Pressable>
      </View>
    </>
  );
}
