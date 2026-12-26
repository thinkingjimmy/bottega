// bottega: Share Connect account display naming with web and mobile.
import { resolveConnectAccountIdentity } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAuth, useUser } from "@clerk/react";
import { useAtomValue } from "@effect/atom-react";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import {
  AuthAccessWriteScope,
  AuthRelayReadScope,
  AuthRelayWriteScope,
  type AuthSessionState,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { useState } from "react";

import {
  CONNECT_ONBOARDING_OPT_OUT_STORAGE_KEY,
  ConnectOnboardingOptOutSchema,
  EMPTY_CONNECT_ONBOARDING_OPT_OUT_STATE,
} from "~/cloud/connectOnboarding";
import { isRestoredAccount } from "~/cloud/managedAuth";
import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { useCloudLinkController } from "~/cloud/useCloudLinkController";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useUpdatePrimarySettings } from "~/hooks/useSettings";
import { isHostedStaticApp } from "~/hostedPairing";
import {
  useEnvironments,
  usePrimaryEnvironment,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { usePrimaryManagedPolicy } from "~/state/managedPolicy";
import {
  environmentSession,
  readEnvironmentCanConfigureRelay,
  readEnvironmentScope,
  useEnvironmentCanConfigureRelay,
  useEnvironmentScope,
} from "~/state/session";
import {
  type T3ConnectAccountPageUrl,
  useT3ConnectAccountPage,
} from "../clerk/T3ConnectAccountPages";
import { toastManager } from "../ui/toast";
// bottega: Render the compact Bottega Connect checklist setup dialog.
import {
  ConnectSetupDialog,
  useRelayClientInstallInlineHost,
} from "~/bottega/connect/ConnectSetupDialog";
import type { ConnectSetupStep } from "~/bottega/connect/ConnectSetupDialog.logic";

export function ConnectOnboardingDialog() {
  // bottega: Account-only Connect joins and connects automatically without a modal wizard.
  if (!hasCloudPublicConfig() || isHidden("environments-page")) return null;

  return <ConfiguredConnectOnboardingDialog />;
}

type OnboardingStep = ConnectSetupStep;

const EMPTY_SESSION_STATE_ATOM = Atom.make(AsyncResult.initial<AuthSessionState>());

function canPublishOnEnvironment(id: EnvironmentId | null): boolean {
  return (
    id !== null &&
    readEnvironmentScope(id, AuthRelayReadScope) &&
    readEnvironmentScope(id, AuthRelayWriteScope) &&
    readEnvironmentCanConfigureRelay(id)
  );
}

function ConfiguredConnectOnboardingDialog() {
  // Pending Clerk sessions must not look signed out or activation would look like a new sign-in.
  const { isLoaded, isSignedIn, userId } = useAuth({ treatPendingAsSignedOut: false });
  const { user } = useUser();
  const gt = useGT();
  const [optOutState] = useLocalStorage(
    CONNECT_ONBOARDING_OPT_OUT_STORAGE_KEY,
    EMPTY_CONNECT_ONBOARDING_OPT_OUT_STATE,
    ConnectOnboardingOptOutSchema,
  );

  const { environments, isReady: environmentsReady } = useEnvironments();
  // The empty hosted home already adds account computers after sign-in.
  const homeScreenAddsComputers =
    isHostedStaticApp() && environmentsReady && environments.length === 0;
  const primaryEnvironment = usePrimaryEnvironment();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const primarySessionState = useAtomValue(
    primaryEnvironmentId === null
      ? EMPTY_SESSION_STATE_ATOM
      : environmentSession.sessionStateAtom(primaryEnvironmentId),
  );
  const canConfigureRelay = useEnvironmentCanConfigureRelay(primaryEnvironmentId);
  // A policy that turns Connect off leaves nothing to publish; reaching other devices still works.
  const connectAllowed =
    managedCapabilityDenial(usePrimaryManagedPolicy(), "connect") === undefined;
  const canReadRelay = useEnvironmentScope(primaryEnvironmentId, AuthRelayReadScope);
  const canWriteRelay = useEnvironmentScope(primaryEnvironmentId, AuthRelayWriteScope);
  const canManageRelay = canReadRelay && canWriteRelay && canConfigureRelay && connectAllowed;
  const canRequireDeviceApproval = useEnvironmentScope(primaryEnvironmentId, AuthAccessWriteScope);
  const deviceApprovalRequired =
    primaryEnvironment?.serverConfig?.settings.requireConnectDeviceApproval === true;
  const updatePrimarySettings = useUpdatePrimarySettings();
  const sessionScopesKnown =
    primaryEnvironmentId === null ? environmentsReady : primarySessionState._tag !== "Initial";

  const controller = useCloudLinkController(primaryEnvironmentId);
  const accountPage = useT3ConnectAccountPage();
  const showPublishStep = canManageRelay && controller.linkState.target !== null;

  const [requestedAccount, setRequestedAccount] = useState<string | null>(null);
  const [openForAccount, setOpenForAccount] = useState<string | null>(null);
  const [step, setStep] = useState<OnboardingStep>("publish");
  const [exposeEnvironment, setExposeEnvironment] = useState(true);
  useRelayClientInstallInlineHost(openForAccount !== null && step === "download");
  const [publishAgentActivity, setPublishAgentActivity] = useState(true);
  const [requireDeviceApproval, setRequireDeviceApproval] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [prefilledFromLinkState, setPrefilledFromLinkState] = useState(false);
  // Start undefined so an existing account never looks like a fresh sign-in.
  const [observedAccount, setObservedAccount] = useState<string | null | undefined>(undefined);

  const optOutAccounts = optOutState.optOutAccounts;

  // A signed-in snapshot without userId is incomplete; recording signed-out would fake a fresh sign-in.
  if (isLoaded && !(isSignedIn && !userId)) {
    const nextAccount = isSignedIn && userId ? userId : null;
    if (nextAccount !== observedAccount) {
      setObservedAccount(nextAccount);
      if (
        observedAccount !== undefined &&
        nextAccount !== null &&
        !isRestoredAccount(nextAccount)
      ) {
        setRequestedAccount(nextAccount);
      }
    }
  }

  if (openForAccount !== null && (!isSignedIn || userId !== openForAccount)) {
    setOpenForAccount(null);
  }
  if (requestedAccount !== null && (!isSignedIn || userId !== requestedAccount)) {
    setRequestedAccount(null);
  }

  // Wait for the publish target before opening; otherwise the dialog can open before publish
  // becomes available.
  const publishStepDecided = !canManageRelay || controller.linkState.target !== null;

  if (requestedAccount !== null && openForAccount === null) {
    // bottega: Account computers appear directly in Sharing & access, so skip opening when there is no local host to publish.
    if (
      homeScreenAddsComputers ||
      optOutAccounts.includes(requestedAccount) ||
      (sessionScopesKnown && publishStepDecided && !showPublishStep)
    ) {
      setRequestedAccount(null);
    } else if (sessionScopesKnown && publishStepDecided) {
      setRequestedAccount(null);
      setPrefilledFromLinkState(false);
      setExposeEnvironment(true);
      setPublishAgentActivity(true);
      setRequireDeviceApproval(false);
      setStep("publish");
      setOpenForAccount(requestedAccount);
    }
  }

  const linkStateData = controller.linkState.data;
  if (openForAccount !== null && !prefilledFromLinkState && linkStateData !== null) {
    setPrefilledFromLinkState(true);
    if (
      linkStateData.linked &&
      linkStateData.linkRevoked !== true &&
      linkStateData.cloudUserId === openForAccount
    ) {
      setExposeEnvironment(linkStateData.managedTunnelActive ?? linkStateData.linked);
      setPublishAgentActivity(linkStateData.publishAgentActivity);
    }
  }

  // bottega: Allow dismissing cleanly at any step, including moving active setup to the background.
  const dismiss = () => {
    setOpenForAccount(null);
  };

  const applyPublishSelection = async () => {
    if (isApplying) return;
    // Onboarding only turns approval on; turning it off stays in Settings. Publishing waits
    // for the save, so a failed save cannot leave the machine reachable without approval.
    if (requireDeviceApproval && !deviceApprovalRequired) {
      setIsApplying(true);
      const saved = await new Promise<boolean>((resolve) =>
        updatePrimarySettings(
          { requireConnectDeviceApproval: true },
          { onSaved: () => resolve(true), onFailed: () => resolve(false) },
        ),
      );
      setIsApplying(false);
      if (!saved) return;
    }
    if (!canPublishOnEnvironment(primaryEnvironmentId)) {
      dismiss();
      return;
    }
    if (linkStateData === null || controller.linkState.error !== null) return;
    // Onboarding only enables links; both toggles off must preserve existing links.
    if (!exposeEnvironment && !publishAgentActivity) {
      dismiss();
      return;
    }
    setIsApplying(true);
    // bottega: Enter the persistent 3-row checklist while checking/installing the relay helper.
    setStep("download");
    const ok = await controller.reconcileCloudState({
      managedTunnel: exposeEnvironment,
      publish: publishAgentActivity,
    });
    setIsApplying(false);
    if (!ok) {
      // bottega: Return to configure so inline errors or tunnel limits are visible and retryable.
      setStep("publish");
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`Bottega Connect enabled`,
      description: exposeEnvironment
        ? gt`This environment is available to your other devices through Bottega Connect.`
        : gt`This environment publishes agent activity to your mobile clients.`,
    });
    setStep("devices");
  };

  const openAccountPage = accountPage.open;
  // The account page is a Clerk modal, so close this dialog before it opens.
  const leaveForAccountPage = openAccountPage
    ? (page: T3ConnectAccountPageUrl) => {
        dismiss();
        openAccountPage(page);
      }
    : null;

  // bottega: Prefer profile name or username over raw email.
  const accountLabel = resolveConnectAccountIdentity(user).displayName;

  // bottega: Delegate presentation to Bottega's compact checklist setup dialog.
  return (
    <ConnectSetupDialog
      open={openForAccount !== null}
      step={step}
      isApplying={isApplying}
      computerName={primaryEnvironment?.label ?? null}
      accountLabel={accountLabel}
      exposeEnvironment={exposeEnvironment}
      publishAgentActivity={publishAgentActivity}
      requireDeviceApproval={
        canRequireDeviceApproval ? requireDeviceApproval || deviceApprovalRequired : null
      }
      requireDeviceApprovalLocked={deviceApprovalRequired}
      disabled={isApplying || !canManageRelay || linkStateData === null}
      operationError={controller.operationError ?? controller.linkState.error}
      tunnelLimit={controller.tunnelLimit}
      portals={accountPage.portals}
      onOpenAccountPage={leaveForAccountPage}
      onExposeEnvironmentChange={(enabled) => {
        if (canPublishOnEnvironment(primaryEnvironmentId)) setExposeEnvironment(enabled);
      }}
      onPublishAgentActivityChange={(enabled) => {
        if (canPublishOnEnvironment(primaryEnvironmentId)) setPublishAgentActivity(enabled);
      }}
      onRequireDeviceApprovalChange={setRequireDeviceApproval}
      onTurnOn={() => void applyPublishSelection()}
      onDismiss={dismiss}
    />
  );
}
