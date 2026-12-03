/**
 * [INPUT]: Bottega account transitions, root navigation, and first-environment setup.
 * [OUTPUT]: Schedules the Connect setup sheet when the app needs it.
 * [POS]: Coordinates account sign-in and the separate workspace setup sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { rootNavigationRef, whenRootNavigationReady } from "../../lib/rootNavigation";
import { isConnectOnboardingOptedOut } from "./connectOnboardingOptOut";

// Sign-in happens in its own modal; give its session-state transition a beat to
// settle before presenting another formSheet on top.
const PRESENT_ONBOARDING_DELAY_MS = 600;

interface PendingRequest {
  readonly accountId: string;
  readonly timer: ReturnType<typeof setTimeout>;
}

// Retain the account id so sign-out cannot present onboarding for the wrong account.
let pending: PendingRequest | null = null;

// bottega: During first setup, return from sign-in to the flow's own device list.
let firstEnvironmentFlows = 0;

export function suppressConnectOnboarding() {
  firstEnvironmentFlows += 1;
  clearConnectOnboardingRequest();
  return () => {
    firstEnvironmentFlows -= 1;
  };
}

export function requestConnectOnboarding(accountId: string): void {
  clearConnectOnboardingRequest();
  // bottega: The first-environment screen already presents discovery.
  if (firstEnvironmentFlows > 0) return;
  const request: PendingRequest = {
    accountId,
    timer: setTimeout(() => {
      void (async () => {
        const optedOut = await isConnectOnboardingOptedOut(accountId).catch(() => false);
        // A sign-out or a newer sign-in may have replaced this request while
        // the opt-out read was in flight.
        if (pending !== request) return;
        if (optedOut) {
          pending = null;
          return;
        }
        // Stays pending until navigation is ready, so a sign-out meanwhile still cancels it.
        whenRootNavigationReady(() => {
          if (pending !== request) return;
          pending = null;
          rootNavigationRef.navigate("ConnectOnboarding");
        });
      })();
    }, PRESENT_ONBOARDING_DELAY_MS),
  };
  pending = request;
}

export function clearConnectOnboardingRequest(): void {
  if (pending === null) return;
  clearTimeout(pending.timer);
  pending = null;
}
