/**
 * [INPUT]: deviceCloseDialogAtom state and router navigation to Settings → Devices.
 * [OUTPUT]: BottegaDeviceCloseDialogHost — close-tab shutdown confirmation modal without Cancel button or bottom divider.
 * [POS]: Mounted alongside DeviceSetupDialogHost in ChatView via ChatOverlayHosts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var, plural, part } from "gt-react";
import { PowerIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { deviceCloseDialogAtom, settleDeviceCloseDialog } from "./deviceCloseConfirm";

export function BottegaDeviceCloseDialogHost(props: { readonly threadKey: string | null }) {
  const request = useAtomValue(deviceCloseDialogAtom);
  const open =
    props.threadKey !== null && request !== null && request.threadKey === props.threadKey;

  if (!open || !request) return null;
  return (
    <BottegaDeviceCloseDialogInner
      key={`${request.threadKey}:${request.targets.map((target) => target.device.id).join(",")}`}
      targets={request.targets}
    />
  );
}

function BottegaDeviceCloseDialogInner(props: {
  readonly targets: ReadonlyArray<{
    readonly device: {
      readonly hostId: string;
      readonly id: string;
      readonly name: string;
      readonly version: string;
    };
    readonly hostLabel: string;
  }>;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [remember, setRemember] = useState(false);
  const count = props.targets.length;

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) settleDeviceCloseDialog("cancel");
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {gt({ context: "dialog title when closing a device panel tab" })`Close device tab?`}
          </DialogTitle>
          <DialogDescription>
            {gt`Running simulators consume significant memory. Choose whether to stop ${plural(
              { count },
              {
                one: part`this simulator`,
                other: part`these ${{ count }} simulators`,
              },
            )} when closing the tab.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5 px-6 pb-4">
          <div className="flex flex-col gap-2">
            {props.targets.map(({ device, hostLabel }) => (
              <div
                key={`${device.hostId}:${device.id}`}
                className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5"
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background text-muted-foreground">
                  <SmartphoneIcon className="size-4" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{device.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {`${hostLabel} · ${device.version}`}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-success-foreground">
                  <span className="size-1.5 rounded-full bg-current" aria-hidden />
                  <T context="device state">Running</T>
                </span>
              </div>
            ))}
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground select-none">
            <Checkbox
              checked={remember}
              onCheckedChange={(checked) => setRemember(Boolean(checked))}
              className="mt-0.5"
            />
            <span>
              <T>
                Remember my choice. You can change this anytime in{" "}
                <Var>
                  <button
                    type="button"
                    className="cursor-pointer font-medium text-foreground underline underline-offset-2 hover:opacity-80"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      settleDeviceCloseDialog("cancel");
                      void navigate({ to: "/settings/devices" });
                    }}
                  >
                    {gt`Settings → Devices`}
                  </button>
                </Var>
                .
              </T>
            </span>
          </label>
        </div>

        <DialogFooter variant="bare">
          <Button
            variant="outline"
            size="md"
            onClick={() => settleDeviceCloseDialog("keep", remember)}
          >
            <T>Close tab only</T>
          </Button>
          <Button
            variant="default"
            size="md"
            onClick={() => settleDeviceCloseDialog("stop", remember)}
          >
            <PowerIcon className="size-3.5" aria-hidden />
            <T>Close &amp; stop</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
