/**
 * [INPUT]: Saved environments, mobile preferences, and the setup screens.
 * [OUTPUT]: FirstEnvironmentFlow, the full-window setup before the workspace.
 * [POS]: Owns setup navigation and serializes changes to the first environment.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RELAY_ROUTE_ID } from "@t3tools/client-runtime/connection";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";

import { environmentCatalog } from "../../../connection/catalog";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useWorkspaceEnvironments } from "../../../state/workspace";
import { suppressConnectOnboarding } from "../../cloud/connectOnboarding";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { FirstEnvironmentCloud } from "./FirstEnvironmentCloud";
import { selectPrimaryOnboardingEnvironment } from "./FirstEnvironmentLayout.logic";
import { FirstEnvironmentManual, FirstEnvironmentScanner } from "./FirstEnvironmentPairing";
import { FirstEnvironmentWelcome } from "./FirstEnvironmentScreen";
import { FirstEnvironmentStatus } from "./FirstEnvironmentStatus";

type Step = "welcome" | "scan" | "manual" | "cloud";

export function FirstEnvironmentFlow() {
  const gt = useGT();
  const allEnvironments = useWorkspaceEnvironments();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences, { reportFailure: false });
  const remove = useAtomCommand(environmentCatalog.remove, { reportFailure: false });
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  const cloudConfigured = hasCloudPublicConfig();
  const accountOnly = cloudConfigured && isHidden("non-account-pairing");
  const environment = selectPrimaryOnboardingEnvironment(allEnvironments, accountOnly);
  const [steps, setSteps] = useState<ReadonlyArray<Step>>(() =>
    accountOnly
      ? ["cloud"]
      : environment
        ? ["welcome", environment.isRelayManaged ? "cloud" : "manual"]
        : ["welcome"],
  );
  const [draft, setDraft] = useState({ address: "", code: "" });
  const [busy, setBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const operation = useRef(false);
  const step = steps.at(-1) ?? (accountOnly ? "cloud" : "welcome");
  const pending =
    AsyncResult.isSuccess(preferences) && preferences.value.firstEnvironmentPending === true;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- this screen owns Connect discovery while first setup is mounted
  useEffect(suppressConnectOnboarding, []);

  const open = (next: Step) => {
    setSetupError(null);
    setSteps((previous) => [...previous, next]);
  };

  const runConnection = async (attempt: () => Promise<void>) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setSetupError(null);
    const rememberPending = async () =>
      pending || (await savePreferences({ firstEnvironmentPending: true }))._tag === "Success";
    try {
      const saved = await rememberPending();
      if (saved) {
        await attempt();
      } else {
        setSetupError(gt`Could not save connection setup. Try again.`);
      }
    } catch {
      setSetupError(gt`Could not connect`);
    }
    operation.current = false;
    setBusy(false);
  };

  const cancelConnection = () => {
    if (!environment) return;
    void runConnection(async () => {
      // Remove only the relay route so cancelling Connect setup preserves any saved direct/Wi-Fi
      // route on the same environment (when relay is the last route, removeRoute deletes the entry).
      const result = environment.isRelayManaged
        ? await removeRoute({
            environmentId: environment.environmentId,
            routeId: RELAY_ROUTE_ID,
          })
        : await remove(environment.environmentId);
      if (result._tag !== "Success") {
        setSetupError(gt`Could not cancel the connection. Try again.`);
      }
    });
  };

  const goBack = () => {
    if (operation.current) return;
    if (environment) {
      cancelConnection();
      return;
    }
    setSetupError(null);
    setSteps((previous) => (previous.length > 1 ? previous.slice(0, -1) : previous));
  };

  if (cloudConfigured && (step === "cloud" || environment?.isRelayManaged)) {
    return (
      <FirstEnvironmentCloud
        environment={environment}
        busy={busy}
        setupError={setupError}
        onBack={accountOnly && steps.length <= 1 ? undefined : goBack}
        onUseWifi={() => open("scan")}
        onCancelConnection={cancelConnection}
        runConnection={runConnection}
      />
    );
  }
  if (environment) {
    return (
      <FirstEnvironmentStatus
        environment={environment}
        busy={busy}
        setupError={setupError}
        onCancel={cancelConnection}
      />
    );
  }

  const pairing = {
    busy,
    setupError,
    onBack: goBack,
    onManual: () => open("manual"),
    runConnection,
  };
  switch (step) {
    case "scan":
      return <FirstEnvironmentScanner {...pairing} />;
    case "manual":
      return <FirstEnvironmentManual {...pairing} draft={draft} onChangeDraft={setDraft} />;
    default:
      return (
        <FirstEnvironmentWelcome
          cloudConfigured={cloudConfigured}
          onCloud={() => open("cloud")}
          onScan={() => open("scan")}
          onManual={() => open("manual")}
        />
      );
  }
}
