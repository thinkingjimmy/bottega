/**
 * [INPUT]: Target DeviceSummary, host label, deletion loading state, and confirm/cancel callbacks.
 * [OUTPUT]: BottegaDeviceDeleteDialog — single-device delete confirmation dialog matching Bottega's calm neutral style.
 * [POS]: Confirmation modal triggered from apps/web/src/bottega/device/BottegaDeviceList.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DeviceSummary } from "@t3tools/contracts/device";
import { useGT } from "gt-react";
import { CircleAlertIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { formatDeviceDiskSize } from "./deviceList.logic";

export interface BottegaDeviceDeleteDialogProps {
  readonly device: DeviceSummary | null;
  readonly hostLabel: string;
  readonly deleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: (device: DeviceSummary) => void;
}

export function BottegaDeviceDeleteDialog(props: BottegaDeviceDeleteDialogProps) {
  const gt = useGT();
  const device = props.device;
  const sizeLabel = formatDeviceDiskSize(device?.diskBytes);
  const stateLabel = device?.booted
    ? gt({ context: "device state" })`Running`
    : gt({ context: "device state" })`Stopped`;

  return (
    <Dialog
      open={device !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen && !props.deleting) props.onCancel();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!props.deleting}>
        <DialogHeader>
          <DialogTitle>{gt`Delete simulator?`}</DialogTitle>
          <DialogDescription>
            {gt`This permanently removes the simulator along with all installed apps and data. This action cannot be undone.`}
          </DialogDescription>
        </DialogHeader>

        {device ? (
          <div className="flex flex-col gap-3.5 px-6 pb-4">
            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-3">
              <div className="flex size-8.5 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background text-muted-foreground">
                <SmartphoneIcon className="size-4" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{device.name}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {`${props.hostLabel} · ${device.version} · ${stateLabel}`}
                </p>
              </div>
              {sizeLabel ? (
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-2xs font-semibold text-foreground tabular-nums">
                  {gt`Free ${{ size: sizeLabel }}`}
                </span>
              ) : null}
            </div>

            {device.booted ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-foreground" aria-hidden />
                <span>
                  {gt`This simulator is currently running. Confirming will stop and disconnect any active preview session before deleting it.`}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" size="md" disabled={props.deleting} onClick={props.onCancel}>
            {gt`Cancel`}
          </Button>
          <Button
            variant="destructive"
            size="md"
            disabled={props.deleting || !device}
            onClick={() => {
              if (device) props.onConfirm(device);
            }}
          >
            {props.deleting ? (
              <Spinner size="xs" />
            ) : (
              <Trash2Icon className="size-3.5" aria-hidden />
            )}
            {props.deleting
              ? gt`Deleting…`
              : device?.booted
                ? gt`Stop and delete`
                : gt({ context: "dialog confirm button, permanently deletes a simulator" })`Delete`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
