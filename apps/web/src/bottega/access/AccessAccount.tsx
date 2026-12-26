/**
 * [INPUT]: Clerk, the Connect controller, the hosted web app address, and the selected environment.
 * [OUTPUT]: Client sign-in state, retryable desktop sign-in, account preferences, the setup identity, and this computer's remote control: on, off, paused by the account's plan, the switch from another computer when the account is full, and a turn-on that the ended plan refused. Each change of remote control tells the plan store to read the plan again.
 * [POS]: Account state shared by access onboarding and management.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { useAuth, useClerk, useUser } from "@clerk/react";
import { isClerkAPIResponseError } from "@clerk/react/errors";
import { useSignIn, useSignUp } from "@clerk/react/legacy";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import {
  revokeClerkSignInSession,
  type ClerkLikeForSignOut,
  type ClerkSessionRevocationResult,
} from "@t3tools/client-runtime/bottega/connect-sign-out";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthRelayWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { ArrowRightIcon, ExternalLinkIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import {
  createContext,
  type ReactNode,
  use,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { signOutAccount } from "../connect/connectRevocations";
import { resolveClerkSignInProps } from "~/components/clerk/authRedirect";
import { retryClerkLoad } from "~/components/clerk/clerkLoadFailure";
import { useT3ConnectAccountPage } from "~/components/clerk/T3ConnectAccountPages";
import { useT3ConnectAuthPrompt } from "~/components/clerk/useT3ConnectAuthPrompt";
import {
  unlinkEnvironment,
  syncRemoteControl as syncRemoteControlAtom,
  turnOffRemoteControl as turnOffRemoteControlAtom,
} from "~/cloud/linkEnvironmentAtoms";
import {
  refreshManagedTunnelUsage,
  useManagedRelayEnvironments,
  useManagedTunnelUsage,
} from "~/cloud/managedRelayState";
import type { CloudLinkTarget } from "~/cloud/linkEnvironment";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { relayFailureReason } from "~/cloud/relayFailureReason";
import { resolveRelayClerkTokenOptions } from "~/cloud/publicConfig";
import { useCloudLinkController } from "~/cloud/useCloudLinkController";
import { isManagedTunnelActive } from "~/cloud/t3ConnectState";
import { useT3ConnectTurnOn } from "~/cloud/useT3ConnectTurnOn";
import { Button } from "~/components/ui/button";
import { isElectron } from "~/env";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { configuredHostedAppUrl, isHostedStaticApp } from "~/hostedPairing";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { relayEnvironmentDiscovery } from "~/state/relay";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { ConnectPlanStoreContext } from "~/bottega/connect/useConnectPlan";
import {
  clearUpgradeTurnOnIntent,
  readUpgradeTurnOnIntent,
  resolveUpgradeTurnOn,
  resolveUpgradeTurnOnEligibility,
} from "~/bottega/connect/upgradeTurnOn.logic";
import { isSharingAccountFull } from "./AccessAccount.logic";
import { SHARING_OAUTH_CALLBACK, sharingConnectIntentKey } from "./accessState";
import { SignInActions } from "./parts/SignInActions";
import { resumePausedRemoteControl, withdrawPausedRemoteControl } from "./pausedRemoteControl";
import {
  hostKnowsPlans,
  hostRemoteControlState,
  isRemoteControlPaused,
  resolveRemoteControlReading,
} from "./remoteControlState";
import { type RemoteControlTurnOffResult, runRemoteControlTurnOff } from "./remoteControlTurnOff";
import { linkRemoteControlOn } from "./remoteControlTurnOn.logic";
import { type RemoteControlSwitchOffer, useRemoteControlTurnOn } from "./useRemoteControlTurnOn";

export type { RemoteControlTurnOffResult } from "./remoteControlTurnOff";

export type SocialProvider = "oauth_google" | "oauth_apple";
export type EmailSignInFlow = "sign-in" | "sign-up";

function isClerkNotFoundError(error: unknown): boolean {
  if (!isClerkAPIResponseError(error)) return false;
  return error.errors.some(
    (entry) =>
      entry.code === "form_identifier_not_found" || entry.code === "identifier_already_signed_in",
  );
}

function readClerkErrorMessage(error: unknown, fallback: string): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0];
    const detail = first?.longMessage ?? first?.message;
    if (detail) return detail;
  }
  return fallback;
}

// A browser sign-in can outlive Settings. Only the latest attempt for a host owns its saved link request.
const pendingSignIns = new Map<EnvironmentId | null, symbol>();

/** The remote control operation the user asked for; "switch" turns on here and off on another computer. */
export type RemoteControlOperation = "on" | "off" | "switch";

interface SharingAccount {
  readonly signInStatus: "unavailable" | "loading" | "failed" | "ready";
  readonly signedIn: boolean;
  readonly userId: string | null;
  readonly name: string | null;
  readonly email: string | null;
  readonly avatar: string | null;
  readonly active: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly hostDenial: string | null;
  readonly usage: { readonly used: number | null; readonly limit: number | null };
  /** The account has no free computer slot, so this computer cannot join it. */
  readonly outOfComputers: boolean;
  readonly publish: boolean;
  readonly holdWebhooks: boolean;
  readonly canChangePreferences: boolean;
  readonly manage: ((linkedUserId?: string) => void) | null;
  readonly activate: (linkHost: boolean) => void;
  readonly signInWith: (provider: SocialProvider, linkHost: boolean) => Promise<void>;
  readonly startEmailSignIn: (
    email: string,
    linkHost: boolean,
  ) => Promise<
    | { readonly ok: true; readonly flow: EmailSignInFlow }
    | { readonly ok: false; readonly error: string }
  >;
  readonly verifyEmailSignIn: (
    flow: EmailSignInFlow,
    code: string,
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>;
  readonly retryLink: () => Promise<void>;
  readonly signOut: () => Promise<boolean>;
  readonly signOutClient: () => Promise<boolean>;
  readonly revokeDeviceSignIn: (signInId: string) => Promise<ClerkSessionRevocationResult>;
  readonly updatePreferences: (patch: {
    publish?: boolean;
    holdWebhooks?: boolean;
  }) => Promise<void>;
  /** "on" while this computer can be used from the account's other devices: the requested operation wins over a stale link state. */
  readonly remoteControlOn: boolean;
  /**
   * The one eligibility answer of the upgrade turn-on: this client runs on its own computer,
   * the account may manage it, and its remote control is off or paused. It drives both the
   * upgrade's sentence ("This computer also turns remote control on.") and the intent.
   */
  readonly upgradeTurnOnEligible: boolean;
  /**
   * The computer says that the account's plan paused it: the user's choice is still "on",
   * nothing can use the computer, and it comes back by itself. Then `remoteControlOn` is false.
   */
  readonly remoteControlPaused: boolean;
  /**
   * Devices can use this computer now. Unlike `remoteControlOn` it never follows an
   * operation that is in progress over a computer that says "paused".
   */
  readonly remoteControlReachable: boolean;
  /** The computer's server reports its own state: it, and not the plan, says "paused". */
  readonly remoteControlFromHost: boolean;
  /**
   * This client may turn a paused computer off: the computer asks only for the permission to
   * change its Connect state, not for the one to link it that a turn-on needs.
   */
  readonly canWithdrawRemoteControl: boolean;
  /** This sign-in's last turn-on ended with "the plan has ended", until its next turn-on or turn-off. */
  readonly remoteControlRefusedByPlan: boolean;
  /** The remote control operation the user asked for while it runs, surviving row remounts. */
  readonly remoteControlPending: RemoteControlOperation | null;
  /** The switch cannot be reversed while a mutation runs or the reading waits for its confirmation. */
  readonly remoteControlBusy: boolean;
  readonly turnOnRemoteControl: () => Promise<void>;
  /**
   * Set when the user asked to turn remote control on here and the account is full: the user
   * chooses the computer that this one takes the place of.
   */
  readonly remoteControlSwitchOffer: RemoteControlSwitchOffer | null;
  readonly dismissRemoteControlSwitchOffer: () => void;
  /** Turns remote control on here and off on the chosen computer, once this one can be reached. */
  readonly switchRemoteControlHere: (replacedEnvironmentId: EnvironmentId) => Promise<void>;
  readonly turnOffRemoteControl: () => Promise<RemoteControlTurnOffResult>;
  /** Turns off another computer of the account; turning it back on happens there. */
  readonly turnOffRemoteControlFor: (
    environmentId: EnvironmentId,
  ) => Promise<RemoteControlTurnOffResult>;
}

const SharingAccountContext = createContext<SharingAccount>({
  signInStatus: "unavailable",
  signedIn: false,
  userId: null,
  name: null,
  email: null,
  avatar: null,
  active: false,
  busy: false,
  error: null,
  hostDenial: null,
  usage: { used: null, limit: null },
  outOfComputers: false,
  publish: false,
  holdWebhooks: false,
  canChangePreferences: false,
  manage: null,
  activate: () => {},
  signInWith: async () => {},
  startEmailSignIn: async () => ({ ok: false, error: "" }),
  verifyEmailSignIn: async () => ({ ok: false, error: "" }),
  retryLink: async () => {},
  signOut: async () => false,
  signOutClient: async () => false,
  revokeDeviceSignIn: async () => "failed",
  updatePreferences: async () => {},
  remoteControlOn: false,
  upgradeTurnOnEligible: false,
  remoteControlPaused: false,
  remoteControlReachable: false,
  remoteControlFromHost: false,
  canWithdrawRemoteControl: false,
  remoteControlRefusedByPlan: false,
  remoteControlPending: null,
  remoteControlBusy: false,
  turnOnRemoteControl: async () => {},
  remoteControlSwitchOffer: null,
  dismissRemoteControlSwitchOffer: () => {},
  switchRemoteControlHere: async () => {},
  turnOffRemoteControl: async () => ({ ok: false, reason: null, relayTurnedOff: false }),
  turnOffRemoteControlFor: async () => ({ ok: false, reason: null, relayTurnedOff: false }),
});

export function useSharingAccount() {
  return useContext(SharingAccountContext);
}

export function SharingAccountProvider({
  environmentId,
  children,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly children: ReactNode;
}) {
  return hasCloudPublicConfig() ? (
    <ConfiguredSharingAccount key={environmentId ?? "client"} environmentId={environmentId}>
      {children}
    </ConfiguredSharingAccount>
  ) : (
    children
  );
}

function ConfiguredSharingAccount({
  environmentId,
  children,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const { getToken, isLoaded, isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { signIn, setActive } = useSignIn();
  const { signUp } = useSignUp();
  const { user } = useUser();
  const clerk = useClerk();
  const profile = useT3ConnectAccountPage();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const cloud = useCloudLinkController(environmentId);
  const turnOn = useT3ConnectTurnOn(environmentId);
  const canManageRelay = useEnvironmentScope(environmentId, AuthRelayWriteScope);
  const usage = useManagedTunnelUsage();
  const accountEnvironments = useManagedRelayEnvironments();
  // The plan lists the computers that are on, and the first turn-on starts the trial: it is
  // read again after each change of remote control. Nothing is asked while billing is off.
  const planStore = use(ConnectPlanStoreContext);
  const intentKey = environmentId ? sharingConnectIntentKey(environmentId) : null;
  const [activateAfterLogin, setActivateAfterLogin] = useState(() => {
    try {
      return intentKey !== null && sessionStorage.getItem(intentKey) === "1";
    } catch {
      return false;
    }
  });
  const [mutating, setMutating] = useState(false);
  const [remoteControlPending, setRemoteControlPending] = useState<"on" | "off" | null>(null);
  // The refusal stays recorded until the next attempt; a freed slot lets the user try again.
  const accountFull = isSharingAccountFull(cloud.tunnelLimit, usage);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [oauthBusy, setOAuthBusy] = useState(false);
  const [oauthReturn, setOAuthReturn] = useState(() => {
    if (isElectron) return null;
    const url = new URL(window.location.href);
    if (url.searchParams.get(SHARING_OAUTH_CALLBACK) !== "1") return null;
    url.searchParams.delete(SHARING_OAUTH_CALLBACK);
    return url.href;
  });
  const handledOAuthReturn = useRef(false);
  const requestedProfile = useRef<string | null>(null);
  const hostDenial =
    turnOn.kind === "policy"
      ? turnOn.reason
      : turnOn.kind === "on-host"
        ? gt`Open Bottega on that computer to allow connecting to it.`
        : null;

  function rememberIntent(value: boolean) {
    setActivateAfterLogin(value);
    if (!intentKey) return;
    try {
      if (value) sessionStorage.setItem(intentKey, "1");
      else sessionStorage.removeItem(intentKey);
    } catch {
      // The login prompt usually returns in the same window.
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Closing the system browser returns focus without settling Clerk's sign-in promise.
  useEffect(() => {
    if (isElectron && oauthBusy) return subscribeDocumentReturn(() => setOAuthBusy(false));
  }, [oauthBusy]);

  // What the computer itself says: it is the truth about "paused".
  const hostPaused = isRemoteControlPaused(cloud.linkState.data);
  // The ordinary turn-on, as the shared flow below asks for it.
  const linkWithRemoteControlOn = async () => {
    setMutating(true);
    setRemoteControlPending("on");
    // The listing refresh is started but not awaited: the user reads "on" from the pending
    // operation until the listing catches up, instead of flickering back to off in between.
    const link = await linkRemoteControlOn(cloud.reconcileCloudState, cloud.publishAgentActivity, {
      awaitRelayListing: false,
    });
    setMutating(false);
    if (link !== "linked") setRemoteControlPending(null);
    if (link === "linked") planStore.remoteControlChanged();
    return link;
  };
  // The turn-on of a paused computer: it asks for its tunnel itself, and the row reads
  // "Turning on…" until it answers.
  const resumeRemoteControl = async (target: CloudLinkTarget) => {
    setMutating(true);
    setRemoteControlPending("on");
    const link = await resumePausedRemoteControl(target);
    setMutating(false);
    if (link !== "linked") setRemoteControlPending(null);
    if (link === "linked") planStore.remoteControlChanged();
    return link;
  };
  // A switch runs outside this screen and ends on the account's listing. That listing is
  // the relay's word on this computer, as the device list is, and it is read first after a
  // switch: with the computer's own tunnel it says "on" without waiting for the device list.
  const tunnelOn =
    !hostPaused &&
    (cloud.managedTunnelActive ||
      (cloud.linkState.data !== null &&
        isManagedTunnelActive(cloud.linkState.data, undefined) &&
        (accountEnvironments.data?.some(
          (environment) =>
            environment.environmentId === environmentId &&
            environment.endpoint.providerKind === "cloudflare_tunnel",
        ) ??
          false)));
  const remoteControl = useRemoteControlTurnOn({
    environmentId,
    target: cloud.linkState.target,
    linkState: cloud.linkState.data,
    active: tunnelOn,
    tunnelLimit: cloud.tunnelLimit,
    usage,
    link: linkWithRemoteControlOn,
    resume: resumeRemoteControl,
  });
  const { switching } = remoteControl;
  // The card says "limit reached" only where nothing better can be offered. Where this client
  // can turn this computer on, a full account is offered the switch instead.
  const canOfferSwitch = turnOn.kind === "here" && cloud.linkState.target !== null;
  const outOfComputers = accountFull && !tunnelOn && !switching && !canOfferSwitch;
  // The pending reading ends only when the mutation has finished AND the confirmation holds:
  // while either is open the row stays busy, so the switch cannot be reversed against a state
  // that has not caught up. The turn-on is confirmed when this computer's link state reads
  // active AND the relay listing itself contains the tunnel — a missing listing confirms nothing.
  const confirmed =
    remoteControlPending === "on"
      ? cloud.managedTunnelActive && cloud.listedTunnelActive && !hostPaused
      : remoteControlPending === "off"
        ? // A paused computer holds no tunnel and is not off: only its own "off" confirms.
          cloud.linkState.data !== null && !cloud.managedTunnelActive && !hostPaused
        : false;
  if (!mutating && confirmed) {
    setRemoteControlPending(null);
  }
  // A listing that never arrives must not pin the switch on; twenty seconds is several
  // listing refreshes, then the link state speaks for itself again.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A wall-clock deadline: after 20 s the listing's silence outweighs the requested operation.
  useEffect(() => {
    // The deadline is for the confirmation, so it starts when the mutation has finished: an
    // install prompt the user leaves open must not flip the switch back.
    if (remoteControlPending === null || mutating) return;
    const timeout = setTimeout(() => setRemoteControlPending(null), 20_000);
    return () => clearTimeout(timeout);
  }, [remoteControlPending, mutating]);
  // Joining the account is not the switch: the relay turns remote control on for the account's
  // first computer only. The reading follows its answer — "on" from the moment the turn-on is
  // reserved, and the link state alone (off, not busy) for a computer that joins without it.
  const joinAccount = async () => {
    // The computer's membership is decided here, once, and only a computer without a live link
    // joins. A computer of this account keeps the state the user left it in: signing out and
    // back in is not a join. A computer of another account is not moved: its account card says
    // whose it is, and nothing is reserved or linked for the account that signed in.
    if (cloud.linked && !cloud.linkRevoked) return;
    setMutating(true);
    const linked = await cloud.reconcileCloudState(
      { managedTunnel: true, publish: cloud.publishAgentActivity },
      {
        awaitRelayListing: false,
        atSignIn: (remoteControl) => setRemoteControlPending(remoteControl === "on" ? "on" : null),
      },
    );
    setMutating(false);
    if (!linked) setRemoteControlPending(null);
    if (linked) planStore.remoteControlChanged();
  };
  const completeActivation = useEffectEvent(async () => {
    rememberIntent(false);
    await joinAccount();
  });
  const linkLoaded = cloud.linkState.data !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Finish a user-requested link after Clerk returns and the host link settings load.
  useEffect(() => {
    if (activateAfterLogin && isSignedIn && linkLoaded && turnOn.kind === "here") {
      // oxlint-disable-next-line react/set-state-in-effect -- Clerk authentication is the external event that finishes the requested link.
      void completeActivation();
    }
  }, [activateAfterLogin, isSignedIn, linkLoaded, turnOn.kind]);

  function prepareAccountChange(linkHost: boolean) {
    pendingSignIns.delete(environmentId);
    requestedProfile.current = null;
    setMutationError(null);
    rememberIntent(linkHost && turnOn.kind === "here");
  }

  const activate: SharingAccount["activate"] = (linkHost) => {
    prepareAccountChange(linkHost);
    setOAuthBusy(false);
    if (!isSignedIn) openAuthPrompt();
  };

  const signInWith: SharingAccount["signInWith"] = async (strategy, linkHost) => {
    if (!isLoaded || isSignedIn || !signIn || oauthBusy || oauthReturn) return;
    prepareAccountChange(linkHost);
    const attempt = Symbol();
    pendingSignIns.set(environmentId, attempt);
    setOAuthBusy(true);
    const redirectUrlComplete =
      resolveClerkSignInProps(window.location.href, isElectron).forceRedirectUrl ??
      window.location.href;
    const callback = new URL(redirectUrlComplete);
    callback.searchParams.set(SHARING_OAUTH_CALLBACK, "1");
    // The legacy Clerk method uses Electron's OAuth transport and handles its callback in-process.
    const result = await settlePromise(() =>
      signIn.authenticateWithRedirect({
        strategy,
        redirectUrl: callback.href,
        redirectUrlComplete,
        ...(isElectron && {
          __internal_callbackParams: {
            signInForceRedirectUrl: redirectUrlComplete,
            signUpForceRedirectUrl: redirectUrlComplete,
          },
        }),
      }),
    );
    if (pendingSignIns.get(environmentId) !== attempt) return;
    pendingSignIns.delete(environmentId);
    if (result._tag === "Failure") {
      rememberIntent(false);
      setMutationError(gt`Could not sign in. Try again.`);
    }
    setOAuthBusy(false);
  };

  const startEmailSignIn: SharingAccount["startEmailSignIn"] = async (rawEmail, linkHost) => {
    const emailAddress = rawEmail.trim();
    if (!emailAddress || !emailAddress.includes("@")) {
      return { ok: false, error: gt`Enter a valid email address.` };
    }
    if (!isLoaded || !signIn || !signUp) {
      return { ok: false, error: gt`Account sign-in is still loading. Try again.` };
    }
    prepareAccountChange(linkHost);
    setMutating(true);
    let outcome: Awaited<ReturnType<SharingAccount["startEmailSignIn"]>>;
    try {
      const attempt = await signIn.create({ identifier: emailAddress });
      const emailFactor = attempt.supportedFirstFactors?.find(
        (factor) => factor.strategy === "email_code" && "emailAddressId" in factor,
      );
      if (emailFactor && "emailAddressId" in emailFactor) {
        await signIn.prepareFirstFactor({
          strategy: "email_code",
          emailAddressId: emailFactor.emailAddressId,
        });
        outcome = { ok: true, flow: "sign-in" };
      } else {
        rememberIntent(false);
        outcome = {
          ok: false,
          error: gt`This account signs in with Apple or Google. Use one of those buttons above.`,
        };
      }
    } catch (caught) {
      if (isClerkNotFoundError(caught)) {
        try {
          await signUp.create({ emailAddress });
          await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
          outcome = { ok: true, flow: "sign-up" };
        } catch (signUpError) {
          rememberIntent(false);
          outcome = {
            ok: false,
            error: readClerkErrorMessage(signUpError, gt`Could not send a verification code.`),
          };
        }
      } else {
        rememberIntent(false);
        outcome = {
          ok: false,
          error: readClerkErrorMessage(caught, gt`Could not send a verification code.`),
        };
      }
    }
    setMutating(false);
    return outcome;
  };

  const verifyEmailSignIn: SharingAccount["verifyEmailSignIn"] = async (flow, rawCode) => {
    const code = rawCode.replace(/\D/gu, "");
    if (!isLoaded || !signIn || !signUp || !setActive) {
      return { ok: false, error: gt`Account sign-in is still loading. Try again.` };
    }
    if (code.length < 6) {
      return { ok: false, error: gt`Enter the 6-digit code from your email.` };
    }
    setMutating(true);
    let outcome: Awaited<ReturnType<SharingAccount["verifyEmailSignIn"]>>;
    try {
      const result =
        flow === "sign-in"
          ? await signIn.attemptFirstFactor({ strategy: "email_code", code })
          : await signUp.attemptEmailAddressVerification({ code });
      if (result.status === "complete" && result.createdSessionId) {
        await setActive({ session: result.createdSessionId });
        outcome = { ok: true };
      } else {
        outcome = { ok: false, error: gt`Sign-in did not finish. Try again.` };
      }
    } catch (caught) {
      outcome = {
        ok: false,
        error: readClerkErrorMessage(caught, gt`That code did not work. Check it and try again.`),
      };
    }
    setMutating(false);
    return outcome;
  };

  const retryLink: SharingAccount["retryLink"] = async () => {
    setMutationError(null);
    cloud.linkState.refresh();
    // bottega: only a computer that is not a member yet, or whose link was revoked, links again —
    // an off member must not have its remote control turned back on by a retry. The retry
    // finishes the sign-in, so the relay decides about remote control as it does there.
    if (
      isSignedIn &&
      turnOn.kind === "here" &&
      (!cloud.linked || cloud.linkRevoked) &&
      !accountFull
    ) {
      await joinAccount();
    }
  };

  const completeOAuthReturn = useEffectEvent(async (url: string) => {
    try {
      if (!isSignedIn) {
        await clerk.handleRedirectCallback({
          signInForceRedirectUrl: url,
          signUpForceRedirectUrl: url,
        });
      }
    } catch {
      rememberIntent(false);
      setMutationError(gt`Could not sign in. Try again.`);
    }
    window.history.replaceState(window.history.state, "", url);
    setOAuthReturn(null);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Complete the OAuth redirect when Clerk is ready on return to Settings.
  useEffect(() => {
    if (!oauthReturn || !isLoaded || handledOAuthReturn.current) return;
    handledOAuthReturn.current = true;
    void completeOAuthReturn(oauthReturn);
  }, [isLoaded, oauthReturn]);

  const unlinkLocal = useAtomCommand(unlinkEnvironment, { reportFailure: false });
  const endAccount = async (unlink: boolean) => {
    prepareAccountChange(false);
    setOAuthBusy(false);
    setMutating(true);
    try {
      const target = unlink && cloud.linked && environmentId ? environmentId : undefined;
      return await signOutAccount(
        m,
        async () => {
          if (target) {
            const result = await unlinkLocal({
              target: { environmentId: target },
              clerkToken: null,
            });
            if (result._tag !== "Success") throw new Error("Could not remove the local link.");
          }
          await clerk.signOut();
        },
        target,
      );
    } finally {
      setMutating(false);
    }
  };
  const signOut = () => endAccount(true);
  const signOutClient = () => endAccount(false);

  const revokeDeviceSignIn: SharingAccount["revokeDeviceSignIn"] = (targetSignInId) =>
    revokeClerkSignInSession({
      clerk: clerk as unknown as ClerkLikeForSignOut,
      signedIn: Boolean(isSignedIn),
      targetSignInId,
    });

  const turnOffRelay = useAtomCommand(turnOffRemoteControlAtom, { reportFailure: false });
  const syncRemote = useAtomCommand(syncRemoteControlAtom, { reportFailure: false });
  const refreshRelayEnvironments = useAtomCommand(relayEnvironmentDiscovery.refreshAfterMutation, {
    reportFailure: false,
  });

  const relayClerkToken = async () => {
    const tokenResult = await settlePromise(() => getToken(resolveRelayClerkTokenOptions()));
    return tokenResult._tag === "Success" ? tokenResult.value : null;
  };

  // One path for both turn-offs: the relay answer is the operation; the discovery refresh is
  // started but not awaited, so a slow or asleep computer of the account cannot delay the switch.
  const turnOffRemoteControlInternal = async (
    targetId: EnvironmentId,
    thisComputer: boolean,
  ): Promise<RemoteControlTurnOffResult> => {
    const target = thisComputer ? cloud.linkState.target : null;
    let relayAnswered = false;
    const result = await runRemoteControlTurnOff({
      relayToken: relayClerkToken,
      turnOffAtRelay: async (clerkToken) => {
        const answer = await turnOffRelay({ clerkToken, environmentId: targetId });
        if (answer._tag === "Success") {
          relayAnswered = true;
          // The relay's answer is its word that the computer is off there: it turned it
          // off now, or it was off already ("not linked" reads `ok: false`, not a failure).
          return { answered: true };
        }
        return {
          answered: false,
          reason: isAtomCommandInterrupted(answer)
            ? null
            : relayFailureReason(squashAtomCommandFailure(answer), m),
        };
      },
      thisComputer:
        target === null
          ? null
          : {
              paused: hostPaused,
              sync: async () => {
                const synced = await syncRemote({ target });
                // No state is no answer: only the computer's own "off" finishes the turn-off.
                if (synced._tag === "Failure" || synced.value === null) return null;
                return hostRemoteControlState(synced.value);
              },
              withdrawPaused: () => withdrawPausedRemoteControl(target),
            },
    });
    if (relayAnswered) {
      if (thisComputer) cloud.linkState.refresh();
      // The relay state changed either way, so the screens re-read even when the sync failed.
      void refreshRelayEnvironments();
      refreshManagedTunnelUsage();
      planStore.remoteControlChanged();
    }
    return result;
  };

  const turnOffRemoteControl: SharingAccount["turnOffRemoteControl"] = async () => {
    if (!environmentId) return { ok: false, reason: null, relayTurnedOff: false };
    // At the click, before any answer: the automatic turn-on must not fight an explicit
    // choice, also not one a paused computer makes good without the relay.
    clearUpgradeTurnOnIntent();
    setMutationError(null);
    remoteControl.clearRefusal();
    setMutating(true);
    setRemoteControlPending("off");
    const result = await turnOffRemoteControlInternal(environmentId, true);
    setMutating(false);
    // The failed operation frees the reading at once; a successful one holds "off" until a
    // post-operation link-state read shows it, or the deadline below.
    if (!result.ok) setRemoteControlPending(null);
    return result;
  };

  const turnOffRemoteControlFor: SharingAccount["turnOffRemoteControlFor"] = (targetId) =>
    turnOffRemoteControlInternal(targetId, false);

  // The one reading of "is this computer's remote control on": the requested operation wins
  // over a link state that has not caught up yet, in both directions.
  const remoteControlReading = resolveRemoteControlReading({
    hostPaused,
    tunnelOn,
    pending: remoteControlPending,
    switching,
  });
  const remoteControlOn = remoteControlReading.state === "on";

  // The upgrade turn-on: the intent lives in memory, is consumed here where the turn-on
  // already lives, and fires through the same turnOn as the switch. When the provider is
  // not mounted the intent waits; a restart of the app drops it, which is accepted.
  const relaySession = useAtomValue(managedRelaySessionAtom);
  const planForUpgrade = useSyncExternalStore(
    planStore.subscribe,
    () => {
      const read = planStore.getState().plan;
      return read?.billing === "on" ? read : null;
    },
    () => {
      const read = planStore.getState().plan;
      return read?.billing === "on" ? read : null;
    },
  );
  const upgradeOperationPending = mutating || remoteControlPending !== null || switching;
  // The computer the upgrade was started on is the viewer's own: linked to no account yet,
  // or to the account the viewer is signed in with.
  const upgradeLinkedToViewerOrNoAccount =
    cloud.linkState.data?.cloudUserId == null || cloud.linkState.data.cloudUserId === user?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Acts on the in-memory upgrade intent once the account reads a paid Pro plan: a purchase can complete while no screen is open.
  useEffect(() => {
    const decision = resolveUpgradeTurnOn({
      intent: readUpgradeTurnOnIntent(),
      session: relaySession,
      thisEnvironmentId: environmentId,
      plan: planForUpgrade,
      now: Date.now(),
      computerOn: remoteControlReading.state === "on",
      linkLoaded,
      operationPending: upgradeOperationPending,
      mayManage: canManageRelay,
      turnOnHere: turnOn.kind === "here",
      linkedToViewerOrNoAccount: upgradeLinkedToViewerOrNoAccount,
    });
    if (decision === "drop") {
      clearUpgradeTurnOnIntent();
      return;
    }
    if (decision === "turn-on") {
      // Cleared before the call, so the intent is used once whatever the outcome: a refusal
      // reads like a click that did not turn on — the switch stays off, and no dialog opens.
      clearUpgradeTurnOnIntent();
      void remoteControl.turnOn({ automatic: true });
    }
  });
  const upgradeTurnOnEligible = resolveUpgradeTurnOnEligibility({
    thisEnvironmentId: environmentId,
    controllerOnly: isLocalEnvironmentDisabled(),
    linkLoaded,
    mayManage: canManageRelay,
    computerOffOrPaused: remoteControlReading.state !== "on",
    turnOnHere: turnOn.kind === "here",
    linkedToViewerOrNoAccount: upgradeLinkedToViewerOrNoAccount,
  });

  const updatePreferences: SharingAccount["updatePreferences"] = async (patch) => {
    setMutating(true);
    if (!cloud.managedTunnelActive) {
      // bottega: In the off state the reconcile path would unlink the computer, so the
      // preference goes straight to the host; the link stays untouched.
      const target = cloud.linkState.target;
      if (target) {
        await cloud
          .setCloudPreferences({
            target,
            publishAgentActivity: patch.publish ?? cloud.publishAgentActivity,
            ...(patch.holdWebhooks !== undefined && {
              holdWebhooksWhileOffline: patch.holdWebhooks,
            }),
          })
          .finally(() => setMutating(false));
        return;
      }
      setMutating(false);
      return;
    }
    await cloud
      .reconcileCloudState({
        managedTunnel: cloud.managedTunnelActive,
        publish: patch.publish ?? cloud.publishAgentActivity,
        ...(patch.holdWebhooks !== undefined && { holdWebhooksWhileOffline: patch.holdWebhooks }),
      })
      .finally(() => setMutating(false));
  };
  const identity = resolveConnectAccountIdentity(user);
  const name = identity.name;
  const email = identity.email;
  const openRequestedProfile = useEffectEvent(() => {
    const requested = requestedProfile.current;
    requestedProfile.current = null;
    if (requested && requested === user?.id && requested === cloud.linkState.data?.cloudUserId) {
      profile.open?.();
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Finish opening the linked account after Clerk authenticates its owner.
  useEffect(() => {
    if (isSignedIn && user?.id) openRequestedProfile();
  }, [isSignedIn, user?.id]);

  function manage(linkedUserId?: string) {
    if (profile.open) {
      profile.open();
    } else if (linkedUserId) {
      activate(false);
      requestedProfile.current = linkedUserId;
    }
  }
  return (
    <SharingAccountContext
      value={{
        signInStatus: clerk.status === "error" ? "failed" : isLoaded ? "ready" : "loading",
        signedIn: Boolean(isSignedIn),
        userId: user?.id ?? null,
        active: cloud.managedTunnelActive,
        name,
        email,
        avatar: identity.avatarUrl,
        busy:
          mutating ||
          oauthBusy ||
          oauthReturn !== null ||
          (activateAfterLogin && Boolean(isSignedIn) && cloud.linkState.isPending),
        error:
          mutationError ??
          cloud.operationError ??
          cloud.linkState.error ??
          (outOfComputers ? gt`Your account has reached its computer limit.` : null),
        hostDenial,
        usage,
        outOfComputers,
        publish: cloud.publishAgentActivity,
        holdWebhooks: cloud.holdWebhooksWhileOffline,
        canChangePreferences: canManageRelay && linkLoaded && !cloud.linkRevoked && !mutating,
        remoteControlOn,
        upgradeTurnOnEligible,
        remoteControlPaused: remoteControlReading.state === "paused",
        remoteControlReachable: remoteControlReading.reachable,
        remoteControlFromHost: hostKnowsPlans(cloud.linkState.data),
        // A policy that forbids Connect forbids this too; the relay is told with the account.
        canWithdrawRemoteControl: canManageRelay && turnOn.kind !== "policy",
        remoteControlRefusedByPlan: remoteControl.refusedByPlan,
        remoteControlPending: switching ? "switch" : remoteControlPending,
        remoteControlBusy: mutating || remoteControlPending !== null || switching,
        turnOnRemoteControl: async () => void (await remoteControl.turnOn()),
        remoteControlSwitchOffer: remoteControl.offer,
        dismissRemoteControlSwitchOffer: remoteControl.dismissOffer,
        switchRemoteControlHere: async (replacedEnvironmentId) =>
          void (await remoteControl.switchHere(replacedEnvironmentId)),
        turnOffRemoteControl,
        turnOffRemoteControlFor,
        manage: profile.open || (!isSignedIn && isLoaded) ? manage : null,
        activate,
        signInWith,
        startEmailSignIn,
        verifyEmailSignIn,
        retryLink,
        signOut,
        signOutClient,
        revokeDeviceSignIn,
        updatePreferences,
      }}
    >
      {children}
      {!isSignedIn || oauthReturn ? <div id="clerk-captcha" /> : null}
      {profile.portals}
    </SharingAccountContext>
  );
}

export function SharingSignIn({
  linkHost,
  showProviders = false,
  disabled = false,
}: {
  readonly linkHost: boolean;
  readonly showProviders?: boolean;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const account = useSharingAccount();
  if (account.signInStatus === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {gt`Checking your account…`}
      </p>
    );
  }
  if (account.signInStatus === "failed") {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-muted-foreground">
          {gt`Bottega Connect sign-in did not load. Check your connection, then try again.`}
        </p>
        <Button onClick={retryClerkLoad}>
          <T>Retry sign-in</T>
        </Button>
      </div>
    );
  }
  if (account.signInStatus === "unavailable") {
    if (isHostedStaticApp()) {
      return (
        <p className="text-sm text-muted-foreground">
          <T>Account sign-in is unavailable here.</T>
        </p>
      );
    }
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          <T>Sign in to the web app to see the computers on your account.</T>
        </p>
        <Button
          render={<a href={configuredHostedAppUrl()} target="_blank" rel="noopener noreferrer" />}
        >
          <T>Open web app</T>
          <ExternalLinkIcon aria-hidden />
        </Button>
      </div>
    );
  }
  const open = () => account.activate(linkHost);
  return showProviders ? (
    <SignInActions
      disabled={disabled || account.busy}
      onEmail={open}
      onSignIn={(provider) => void account.signInWith(provider, linkHost)}
    />
  ) : (
    <Button disabled={disabled || account.busy} onClick={open}>
      <T>Sign in</T>
      <ArrowRightIcon aria-hidden />
    </Button>
  );
}
