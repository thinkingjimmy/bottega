/**
 * [INPUT]: Setup step state, active relay reconciliation flag, and relay client install view state.
 * [OUTPUT]: Pure phase resolver and deterministic install progress math for ConnectSetupDialog.
 * [POS]: State-mapping logic for Bottega's compact Connect setup dialog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { RelayClientInstallProgressStage } from "@t3tools/contracts/relayClient";
import type { RelayClientInstallView } from "~/components/cloud/RelayClientInstallDialog";

export type ConnectSetupStep = "publish" | "download" | "devices";
export type ConnectSetupPhase = "configure" | "preparing" | "confirming" | "installing" | "done";

export function resolveConnectSetupPhase(input: {
  readonly step: ConnectSetupStep;
  readonly isApplying: boolean;
  readonly installStatus: RelayClientInstallView["status"];
}): ConnectSetupPhase {
  if (input.step === "devices") return "done";
  if (input.step === "download" || input.isApplying) {
    if (input.installStatus === "confirming") return "confirming";
    if (input.installStatus === "installing") return "installing";
    return "preparing";
  }
  return "configure";
}

export function resolveInstallStepProgress(
  stage: RelayClientInstallProgressStage,
  stages: ReadonlyArray<{ readonly stage: RelayClientInstallProgressStage }>,
): { readonly step: number; readonly total: number; readonly percent: number } {
  const index = stages.findIndex((entry) => entry.stage === stage);
  const total = Math.max(stages.length, 1);
  const step = index >= 0 ? index + 1 : 1;
  return {
    step,
    total,
    percent: Math.round((step / total) * 100),
  };
}
