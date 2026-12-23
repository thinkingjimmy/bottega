import { DownloadIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { useSyncExternalStore } from "react";
import type { RelayClientInstallProgressStage } from "@t3tools/contracts/relayClient";

import {
  completeRelayClientInstallDialogClose,
  readRelayClientInstallDialogState,
  readRelayClientInstallHostedInline,
  type RelayClientInstallDialogState,
  respondToRelayClientInstallConfirmation,
  subscribeRelayClientInstallDialog,
} from "../../cloud/relayClientInstallDialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogAction,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
// bottega: Export install step metadata for the compact Bottega Connect setup checklist.
export const RELAY_CLIENT_INSTALL_STEPS: ReadonlyArray<{
  readonly stage: RelayClientInstallProgressStage;
  readonly label: string;
}> = [
  { stage: "checking", label: msg("Checking current installation") },
  { stage: "waiting_for_lock", label: msg("Waiting for installer") },
  { stage: "downloading", label: msg("Downloading relay client") },
  { stage: "verifying", label: msg("Verifying download") },
  { stage: "installing", label: msg("Installing relay client") },
  { stage: "validating", label: msg("Validating executable") },
  { stage: "activating", label: msg("Activating installation") },
];
const installSteps = RELAY_CLIENT_INSTALL_STEPS;

// bottega: The Bottega Connect setup wizard renders the same install view as one of its steps.
export type RelayClientInstallView = Exclude<RelayClientInstallDialogState, { status: "closing" }>;

export function useRelayClientInstallView(): RelayClientInstallView {
  const state = useSyncExternalStore(
    subscribeRelayClientInstallDialog,
    readRelayClientInstallDialogState,
    readRelayClientInstallDialogState,
  );
  return state.status === "closing" ? state.view : state;
}

function useRelayClientInstallCopy(view: RelayClientInstallView) {
  const gt = useGT();
  const isInstalling = view.status === "installing";
  return {
    title: isInstalling ? gt`Installing relay client` : gt`Install relay client?`,
    description: isInstalling
      ? gt`Bottega is preparing this environment for secure access through Bottega Connect.`
      : gt`Bottega needs the relay client to make this environment available through Bottega Connect.`,
  };
}

function RelayClientInstallDetails({ view }: { readonly view: RelayClientInstallView }) {
  const gt = useGT();
  const m = useMessages();
  if (view.status !== "installing") {
    return (
      <div className="rounded-xl border border-border/70 bg-muted/35 p-3">
        <p className="text-sm font-medium text-foreground">
          <T>Managed relay client</T>
        </p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          <T>
            Bottega will download and install version{" "}
            <Var>{view.status === "confirming" ? view.version : ""}</Var> locally.
          </T>
        </p>
      </div>
    );
  }
  const activeStepIndex = installSteps.findIndex(({ stage }) => stage === view.stage);
  const activeStep = installSteps[activeStepIndex];
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <p aria-live="polite" className="font-medium text-foreground">
          {activeStep ? m(activeStep.label) : null}
        </p>
        <p className="shrink-0 tabular-nums text-muted-foreground">
          {gt`${{ step: activeStepIndex + 1 }} of ${{ total: installSteps.length }}`}
        </p>
      </div>
      <progress
        aria-label={gt`Relay client installation progress`}
        className="h-2 w-full appearance-none overflow-hidden rounded-full bg-muted forced-colors:border [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary forced-colors:[&::-moz-progress-bar]:bg-[Highlight] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary forced-colors:[&::-webkit-progress-value]:bg-[Highlight]"
        max={installSteps.length}
        value={activeStepIndex + 1}
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        <T>Keep Bottega open while the relay client is installed.</T>
      </p>
    </div>
  );
}

export function RelayClientInstallDialog() {
  const state = useSyncExternalStore(
    subscribeRelayClientInstallDialog,
    readRelayClientInstallDialogState,
    readRelayClientInstallDialogState,
  );
  // bottega: Stay closed while the setup wizard shows the install inline.
  const hostedInline = useSyncExternalStore(
    subscribeRelayClientInstallDialog,
    readRelayClientInstallHostedInline,
    readRelayClientInstallHostedInline,
  );
  const view = state.status === "closing" ? state.view : state;
  const copy = useRelayClientInstallCopy(view);
  const isConfirming = view.status === "confirming";

  return (
    <Dialog
      open={!hostedInline && (state.status === "confirming" || state.status === "installing")}
      onOpenChange={(open) => {
        if (!open && isConfirming) {
          respondToRelayClientInstallConfirmation(false);
        }
      }}
      onOpenChangeComplete={(open) => {
        if (!open) {
          completeRelayClientInstallDialogClose();
        }
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={isConfirming}>
        <DialogHeader>
          <div className="flex size-9 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
            <DownloadIcon aria-hidden className="size-4.5 text-muted-foreground" />
          </div>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <DialogPanel scrollFade={false}>
          <RelayClientInstallDetails view={view} />
        </DialogPanel>
        {isConfirming ? (
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => respondToRelayClientInstallConfirmation(false)}
            >
              <T>Cancel</T>
            </Button>
            <DialogAction onClick={() => respondToRelayClientInstallConfirmation(true)}>
              <T>Download and install</T>
            </DialogAction>
          </DialogFooter>
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}
