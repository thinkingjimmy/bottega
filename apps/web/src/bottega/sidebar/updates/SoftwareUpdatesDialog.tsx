/**
 * [INPUT]: Live update groups, check and download progress, provider auto-update state, and upgrade/settings actions.
 * [OUTPUT]: The sidebar software update dialog, inline provider upgrade confirmations, auto-update settings link, and anchored restart confirmations.
 * [POS]: Presentation for the sidebar's per-device upgrade list.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { CheckIcon, ServerIcon, TriangleAlertIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useId, useRef } from "react";

import { AnimatedWidth } from "~/components/AnimatedWidth";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { useInlineActionConfirm } from "~/components/pullRequest/useInlineActionConfirm";
import { Button } from "~/components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { ScrollArea } from "~/components/ui/scroll-area";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { SoftwareUpdateGroup, SoftwareUpdateRow } from "./useSoftwareUpdates";

export function SoftwareUpdatesDialog({
  open,
  onOpenChange,
  groups,
  checking,
  onAction,
  onOpenProviderAutoUpdate,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly groups: ReadonlyArray<SoftwareUpdateGroup>;
  readonly checking: boolean;
  readonly onAction: (id: string) => void;
  readonly onOpenProviderAutoUpdate?: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const popupRef = useRef<HTMLDivElement>(null);
  const fitPopupOnOpen = useStableCallback((popup: HTMLDivElement | null) => {
    popupRef.current = popup;
    if (!popup) return;
    // Keep the centered dialog still as results arrive. A new opening fits the current list.
    popup.style.height = "";
    popup.style.height = `${popup.offsetHeight}px`;
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        ref={open ? fitPopupOnOpen : undefined}
        initialFocus={popupRef}
        finalFocus={(interaction) => interaction === "keyboard"}
        bottomStickOnMobile={false}
        className="max-h-[calc(100dvh-2rem)] sm:max-w-[27rem]"
      >
        <header className="shrink-0 ps-5 pe-12 pt-4 pb-3">
          <DialogTitle>
            <T>Software updates</T>
          </DialogTitle>
        </header>
        <ScrollArea scrollFade className="min-h-0">
          <div className="flex flex-col gap-3 px-5 pb-4">
            {groups.map((group) => (
              <section key={group.id ?? "this-computer"} className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 wrap-anywhere text-muted-foreground text-xs font-medium">
                    {group.label}
                  </h3>
                  {!isHidden("provider-auto-update") &&
                  onOpenProviderAutoUpdate &&
                  group.id !== null &&
                  group.rows.some((row) => row.kind === "provider") ? (
                    <button
                      type="button"
                      onClick={() => onOpenProviderAutoUpdate(group.id!)}
                      className="shrink-0 cursor-pointer rounded-sm text-2xs font-medium text-muted-foreground underline-offset-2 outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {group.autoUpdateProviders === true ? (
                        <T>Auto-update CLIs: On</T>
                      ) : group.autoUpdateProviders === false ? (
                        <T>Auto-update CLIs: Off</T>
                      ) : (
                        <T>Auto-update settings</T>
                      )}
                    </button>
                  ) : null}
                </div>
                {group.rows.length > 0 ? (
                  <ul className="flex min-w-0 flex-col" aria-label={group.label}>
                    {group.rows.map((row) => (
                      <UpdateRow
                        key={`${row.id}:${row.targetVersion ?? ""}`}
                        row={row}
                        onAction={onAction}
                      />
                    ))}
                  </ul>
                ) : null}
                {group.unavailable ? (
                  <p className="wrap-anywhere text-muted-foreground text-xs">{group.unavailable}</p>
                ) : null}
              </section>
            ))}
            {groups.length === 0 ? (
              <p role="status" className="text-muted-foreground text-sm">
                {checking ? gt`Checking for updates…` : <T>No updates available</T>}
              </p>
            ) : null}
          </div>
        </ScrollArea>
      </DialogPopup>
    </Dialog>
  );
}

function UpdateRow({
  row,
  onAction,
}: {
  readonly row: SoftwareUpdateRow;
  readonly onAction: (id: string) => void;
}) {
  const version =
    row.status === "upgraded"
      ? row.targetVersion
      : row.currentVersion && row.targetVersion && row.currentVersion !== row.targetVersion
        ? `${row.currentVersion} → ${row.targetVersion}`
        : (row.targetVersion ?? row.currentVersion);
  return (
    <li className="flex min-h-12 min-w-0 items-center gap-3 py-1">
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground"
      >
        {row.provider ? (
          <ProviderInstanceIcon
            driverKind={row.provider.driver}
            displayName={row.name}
            iconClassName="size-[18px]"
          />
        ) : row.kind === "server" ? (
          <ServerIcon className="size-[18px]" />
        ) : (
          <img src="/icon-192x192.png" alt="" width={20} height={20} className="rounded-sm" />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="wrap-anywhere text-sm font-medium">{row.name}</span>
        {version ? (
          <span className="wrap-anywhere text-muted-foreground text-xs tabular-nums">
            {version}
            {row.downloaded && row.status !== "upgraded" ? (
              <>
                {" "}
                · <T>Downloaded</T>
              </>
            ) : null}
          </span>
        ) : null}
      </div>
      <UpdateRowAction row={row} onAction={onAction} />
    </li>
  );
}

function UpdateRowAction({
  row,
  onAction,
}: {
  readonly row: SoftwareUpdateRow;
  readonly onAction: (id: string) => void;
}) {
  const gt = useGT();
  if (row.status === "download") {
    return (
      <Button
        size="md"
        variant="outline"
        aria-label={gt`Download ${{ name: row.name }}`}
        onClick={() => onAction(row.id)}
      >
        <T>Download</T>
      </Button>
    );
  }
  if (row.status === "upgrade") {
    return row.kind === "provider" ? (
      <ProviderUpgradeButton row={row} onConfirm={() => onAction(row.id)} />
    ) : (
      <UpgradeConfirmation kind={row.kind} row={row} onConfirm={() => onAction(row.id)} />
    );
  }
  const status =
    row.status === "waiting"
      ? gt`Waiting for another upgrade`
      : row.status === "upgraded"
        ? gt`Upgraded`
        : row.status === "downloading"
          ? row.progress == null
            ? gt`Downloading…`
            : gt`Downloading ${{ percent: Math.floor(row.progress) }}%`
          : gt`Upgrading…`;
  return (
    <span
      role="status"
      className="max-w-[45%] text-right text-muted-foreground text-xs tabular-nums"
    >
      {status}
    </span>
  );
}

function ProviderUpgradeButton({
  row,
  onConfirm,
}: {
  readonly row: SoftwareUpdateRow;
  readonly onConfirm: () => void;
}) {
  const gt = useGT();
  const inlineConfirm = useInlineActionConfirm("upgrade");
  const armed = inlineConfirm.isArmed("upgrade");

  return (
    <Button
      size="md"
      variant={armed ? "default" : "outline"}
      className="[&_svg]:mx-0"
      aria-label={
        armed
          ? gt`Confirm upgrade of ${{ name: row.name }} on ${{ machine: row.device.label }}?`
          : gt`Upgrade ${{ name: row.name }} on ${{ machine: row.device.label }}`
      }
      onKeyDown={(event) => {
        if (event.repeat && event.key === "Enter") event.preventDefault();
      }}
      {...inlineConfirm.props("upgrade", onConfirm)}
    >
      <AnimatedWidth>
        <span className="grid">
          <span aria-hidden className="invisible col-start-1 row-start-1">
            <T>Upgrade</T>
          </span>
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5">
            {armed ? <CheckIcon aria-hidden className="size-3.5" /> : null}
            {armed ? <T>Confirm upgrade?</T> : <T>Upgrade</T>}
          </span>
        </span>
      </AnimatedWidth>
    </Button>
  );
}

function UpgradeConfirmation({
  kind,
  row,
  onConfirm,
}: {
  readonly kind: Exclude<SoftwareUpdateRow["kind"], "provider">;
  readonly row: SoftwareUpdateRow;
  readonly onConfirm: () => void;
}) {
  const gt = useGT();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const description =
    kind === "desktop"
      ? gt`Bottega will restart on this computer. Running threads may be interrupted.`
      : kind === "remote-desktop"
        ? gt`Bottega will restart on ${{ machine: row.device.label }}. Running threads there may be interrupted.`
        : gt`The Bottega server on ${{ machine: row.device.label }} will restart. Running threads there may be interrupted.`;

  return (
    <Popover modal="trap-focus">
      <PopoverTrigger
        render={
          <Button
            size="md"
            variant="outline"
            aria-label={gt`Upgrade ${{ name: row.name }} on ${{ machine: row.device.label }}`}
          />
        }
      >
        <T>Upgrade</T>
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        width="md"
        sideOffset={6}
        padding="compact"
        showArrow
        touchBackdrop
        collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
        initialFocus={cancelRef}
        aria-describedby={descriptionId}
      >
        <div className="flex items-start gap-2">
          <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-warning-foreground" />
          <PopoverTitle className="wrap-anywhere">
            {row.targetVersion === null
              ? gt`Upgrade ${{ name: row.name }}?`
              : gt`Upgrade ${{ name: row.name }} to ${{ version: row.targetVersion }}?`}
          </PopoverTitle>
        </div>
        <p
          id={descriptionId}
          className="mt-1.5 wrap-anywhere text-muted-foreground text-sm leading-5"
        >
          {description}
        </p>
        <div className="mt-3 flex flex-wrap justify-end gap-x-2 gap-y-3">
          <PopoverClose render={<Button ref={cancelRef} size="md" variant="secondary" />}>
            <T>Cancel</T>
          </PopoverClose>
          <PopoverClose render={<Button size="md" />} onClick={onConfirm}>
            <T>Continue upgrade</T>
          </PopoverClose>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
