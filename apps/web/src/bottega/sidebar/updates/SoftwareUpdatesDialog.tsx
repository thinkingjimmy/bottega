/**
 * [INPUT]: Live update groups, check and download progress, provider auto-update state, and upgrade/settings actions.
 * [OUTPUT]: The sidebar software update dialog, inline provider and restart upgrade confirmations, and auto-update settings link.
 * [POS]: Presentation for the sidebar's per-device upgrade list.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { CheckIcon, ServerIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { type KeyboardEvent, type RefObject, useId, useRef, useState } from "react";

import { AnimatedWidth } from "~/components/AnimatedWidth";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { useInlineActionConfirm } from "~/components/pullRequest/useInlineActionConfirm";
import { Button } from "~/components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { ScrollArea } from "~/components/ui/scroll-area";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import type { SoftwareUpdateGroup, SoftwareUpdateRow } from "./useSoftwareUpdates";

function preventEnterRepeat(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.repeat && event.key === "Enter") event.preventDefault();
}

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
                      <UpdateRow key={row.id} dialogOpen={open} row={row} onAction={onAction} />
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
  dialogOpen,
  row,
  onAction,
}: {
  readonly dialogOpen: boolean;
  readonly row: SoftwareUpdateRow;
  readonly onAction: (id: string) => void;
}) {
  const gt = useGT();
  const warningId = useId();
  const actionButtonRef = useRef<HTMLButtonElement>(null);
  const eligibleRestartKey =
    dialogOpen && row.kind !== "provider" && row.status === "upgrade"
      ? `${row.id}:${row.targetVersion ?? ""}`
      : null;
  const [armedRestartKey, setArmedRestartKey] = useState<string | null>(null);
  if (armedRestartKey !== null && armedRestartKey !== eligibleRestartKey) {
    setArmedRestartKey(null);
  }
  const isRestartArmed = armedRestartKey !== null && armedRestartKey === eligibleRestartKey;

  const disarm = useStableCallback((restoreFocus: boolean) => {
    if (restoreFocus) actionButtonRef.current?.focus();
    setArmedRestartKey(null);
  });

  const armedRowRef = useStableCallback((node: HTMLLIElement | null) => {
    if (!node) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const doc = node.ownerDocument;
    const view = doc.defaultView ?? window;
    let pointerDownOutside = false;
    doc.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button === 0 && event.target instanceof Node && !node.contains(event.target)) {
          pointerDownOutside = true;
        }
      },
      { capture: true, signal },
    );
    const clearPointerDownOutside = () => {
      pointerDownOutside = false;
    };
    doc.addEventListener("pointerup", clearPointerDownOutside, { capture: true, signal });
    doc.addEventListener("pointercancel", clearPointerDownOutside, { capture: true, signal });
    doc.addEventListener(
      "focusin",
      (event) => {
        if (!pointerDownOutside && event.target instanceof Node && !node.contains(event.target)) {
          disarm(false);
        }
      },
      { capture: true, signal },
    );
    doc.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Node && !node.contains(event.target)) {
          disarm(false);
        }
      },
      { capture: true, signal },
    );
    view.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        disarm(true);
      },
      { capture: true, signal },
    );
    view.addEventListener("blur", () => disarm(false), { signal });
    return () => {
      controller.abort();
    };
  });

  const cancelButtonRef = useStableCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    node.focus();
  });

  const version =
    row.status === "upgraded"
      ? row.targetVersion
      : row.currentVersion && row.targetVersion && row.currentVersion !== row.targetVersion
        ? `${row.currentVersion} → ${row.targetVersion}`
        : (row.targetVersion ?? row.currentVersion);

  const restartWarning =
    row.kind === "desktop"
      ? gt`Bottega will restart. Running threads may stop.`
      : row.kind === "remote-desktop"
        ? gt`Bottega will restart there. Running threads may stop.`
        : gt`Server will restart. Running threads may stop.`;

  return (
    <li
      ref={isRestartArmed ? armedRowRef : undefined}
      className={cn(
        "-mx-2.5 flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-2.5 py-1.5 transition-colors duration-150 ease-out",
        isRestartArmed && "bg-muted/80",
      )}
    >
      <div
        className={cn("flex flex-1 items-center gap-3", isRestartArmed ? "min-w-44" : "min-w-0")}
      >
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
          {isRestartArmed ? (
            <span
              id={warningId}
              role="status"
              className="wrap-anywhere text-warning-foreground text-xs font-medium leading-4"
            >
              {restartWarning}
            </span>
          ) : version ? (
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
      </div>
      <UpdateRowAction
        row={row}
        isRestartArmed={isRestartArmed}
        warningId={warningId}
        actionButtonRef={actionButtonRef}
        cancelButtonRef={cancelButtonRef}
        onArmRestart={() => setArmedRestartKey(eligibleRestartKey)}
        onCancelRestart={() => disarm(true)}
        onConfirmRestart={() => {
          disarm(false);
          onAction(row.id);
        }}
        onAction={onAction}
      />
    </li>
  );
}

function UpdateRowAction({
  row,
  isRestartArmed,
  warningId,
  actionButtonRef,
  cancelButtonRef,
  onArmRestart,
  onCancelRestart,
  onConfirmRestart,
  onAction,
}: {
  readonly row: SoftwareUpdateRow;
  readonly isRestartArmed: boolean;
  readonly warningId: string;
  readonly actionButtonRef: RefObject<HTMLButtonElement | null>;
  readonly cancelButtonRef: (node: HTMLButtonElement | null) => void;
  readonly onArmRestart: () => void;
  readonly onCancelRestart: () => void;
  readonly onConfirmRestart: () => void;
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
    if (row.kind === "provider") {
      return <ProviderUpgradeButton row={row} onConfirm={() => onAction(row.id)} />;
    }
    return (
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1">
        {isRestartArmed ? (
          <Button
            ref={cancelButtonRef}
            size="md"
            variant="ghost-muted"
            onKeyDown={preventEnterRepeat}
            onClick={onCancelRestart}
          >
            <T>Cancel</T>
          </Button>
        ) : null}
        <Button
          ref={actionButtonRef}
          size="md"
          variant={isRestartArmed ? "default" : "outline"}
          aria-label={
            isRestartArmed
              ? gt`Restart and upgrade ${{ name: row.name }} on ${{ machine: row.device.label }}`
              : gt`Upgrade ${{ name: row.name }} on ${{ machine: row.device.label }}`
          }
          aria-describedby={isRestartArmed ? warningId : undefined}
          onKeyDown={preventEnterRepeat}
          onClick={isRestartArmed ? onConfirmRestart : onArmRestart}
        >
          {isRestartArmed ? <T>Restart & upgrade</T> : <T>Upgrade</T>}
        </Button>
      </div>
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
  const inlineConfirm = useInlineActionConfirm(`${row.id}:${row.targetVersion ?? ""}`);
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
      onKeyDown={preventEnterRepeat}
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
