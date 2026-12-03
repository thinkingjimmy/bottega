/**
 * [INPUT]: The relay client install store in ~/cloud/relayClientInstallDialog and the shared install view from ~/components/cloud/RelayClientInstallDialog.
 * [OUTPUT]: Provides ConnectDownloadStep (panel), ConnectDownloadActions (footer buttons), and useRelayClientInstallInlineHost.
 * [POS]: apps/web/src/bottega/connect's Download step; ConnectOnboardingDialog shows it between Publish and Connect devices, so the relay client install never opens a second dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { DownloadIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useEffect } from "react";

import {
  hostRelayClientInstallInline,
  respondToRelayClientInstallConfirmation,
} from "~/cloud/relayClientInstallDialog";
import {
  RelayClientInstallDetails,
  useRelayClientInstallCopy,
  useRelayClientInstallView,
} from "~/components/cloud/RelayClientInstallDialog";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

/** While active, install prompts and progress show in the wizard instead of the global dialog. */
export function useRelayClientInstallInlineHost(active: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the install store's inline-host registration while the Download step is open
  useEffect(() => (active ? hostRelayClientInstallInline() : undefined), [active]);
}

export function ConnectDownloadStep() {
  const view = useRelayClientInstallView();
  const copy = useRelayClientInstallCopy(view);

  if (view.status === "idle") {
    return (
      <div className="flex items-center gap-3 rounded-lg border px-4 py-3">
        <Spinner size="md" tone="muted" />
        <div className="min-w-0">
          <p className="text-sm font-medium">
            <T>Preparing Bottega Connect</T>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            <T>Checking the relay client and connecting this environment.</T>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/60">
          <DownloadIcon aria-hidden className="size-4.5 text-muted-foreground" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium">{copy.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{copy.description}</p>
        </div>
      </div>
      <RelayClientInstallDetails view={view} />
    </div>
  );
}

export function ConnectDownloadActions() {
  const gt = useGT();
  const view = useRelayClientInstallView();

  if (view.status === "confirming") {
    return (
      <>
        <Button variant="ghost" onClick={() => respondToRelayClientInstallConfirmation(false)}>
          <T>Cancel</T>
        </Button>
        <Button onClick={() => respondToRelayClientInstallConfirmation(true)}>
          <T>Download and install</T>
        </Button>
      </>
    );
  }
  return (
    <Button disabled>{view.status === "installing" ? gt("Installing…") : gt("Enabling…")}</Button>
  );
}
