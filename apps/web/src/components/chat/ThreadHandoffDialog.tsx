import { useAtomValue } from "@effect/atom-react";
import { defaultHandoffTarget } from "@t3tools/client-runtime/state/peerLinks";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";

import { useOwnerWindow } from "~/lib/ownerWindow";
// bottega: Delegate inline same-account Connect link-and-move and Connect settings empty state to Bottega helpers.
import {
  ConnectHandoffAccessPanel,
  ConnectHandoffEmptyNotice,
  ConnectHandoffRadioOptions,
  useConnectHandoffLink,
} from "~/bottega/connect/ThreadHandoffConnectLink";
import { useEnvironmentMachines } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { threadHandoffDialog, threadHandoffEnvironment } from "~/state/threadHandoff";
import { useAtomCommand } from "~/state/use-atom-command";
import { DialogWindow } from "../DialogWindow";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Radio, RadioGroup } from "../ui/radio-group";
import { Spinner } from "../ui/spinner";
import { useHandoffProject } from "./useHandoffProject";
import { stackedThreadToast, toastManager } from "../ui/toast";

export function ThreadHandoffDialogHost() {
  const request = useAtomValue(threadHandoffDialog.atom);
  if (request === null) return null;
  const close = () => threadHandoffDialog.close(request);
  return (
    <DialogWindow key={request.id} onWindowClosed={close}>
      <ThreadHandoffDialog threadRef={request.threadRef} onClose={close} />
    </DialogWindow>
  );
}

function ThreadHandoffDialog({
  threadRef,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const machines = useEnvironmentMachines();
  const targets = useEnvironmentQuery(
    threadHandoffEnvironment.options({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  const start = useAtomCommand(threadHandoffEnvironment.start, { reportFailure: false });
  const [picked, setPicked] = useState<EnvironmentId | null>(null);
  const options = targets.data?.options ?? [];
  // bottega: Offer online connected same-account computers directly so handoff works without pre-linking in Settings.
  const handoffLink = useConnectHandoffLink({
    sourceEnvironmentId: threadRef.environmentId,
    optionsLoaded: targets.data !== null,
    existingOptionIds: new Set(options.map((option) => option.environmentId)),
    onLinked: targets.refresh,
  });
  const toLink =
    picked !== null
      ? handoffLink.linkable.find((machine) => machine.environmentId === picked)
      : options.length === 0 && handoffLink.linkable.length === 1
        ? handoffLink.linkable[0]
        : undefined;
  const chosen = toLink === undefined ? defaultHandoffTarget(options, picked) : undefined;
  const target = toLink ?? chosen;
  const needsProject = toLink !== undefined || chosen?.projectSelectionRequired === true;
  const project = useHandoffProject(
    threadRef,
    target?.environmentId,
    needsProject,
    handoffLink.linking,
    chosen?.projectChoices,
  );

  // The move outlasts the dialog: the thread's own notice shows how it goes.
  const startMove = (
    targetEnvironmentId: EnvironmentId,
    targetLabel: string,
    projectId?: ProjectId,
  ) => {
    onClose();
    void start({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        environmentId: targetEnvironmentId,
        ...(projectId === undefined ? {} : { projectId }),
      },
    }).then((result) => {
      if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not move the thread to ${{ machine: targetLabel }}`,
          ...(error instanceof Error ? { description: error.message } : {}),
        }),
      );
    });
  };

  const move = (projectId?: ProjectId) => {
    if (toLink !== undefined) {
      // bottega: Link the same-account computer first, then start the move.
      void handoffLink.linkBeforeMove(toLink).then((ok) => {
        if (ok) startMove(toLink.environmentId, toLink.label, projectId);
      });
    } else if (chosen !== undefined) {
      startMove(chosen.environmentId, chosen.label, projectId);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !handoffLink.linking) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Continue on another machine</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              The thread moves with its conversation and its code, including commits you have not
              pushed and uncommitted changes. This copy becomes read-only.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {targets.data === null && targets.error === null ? (
            <p className="flex items-center gap-2 text-muted-foreground text-sm">
              <Spinner size="sm" />
              <T>Asking linked machines…</T>
            </p>
          ) : targets.data === null ? (
            <p role="alert" className="text-destructive text-sm">
              {targets.error}
            </p>
          ) : options.length === 0 && handoffLink.linkable.length === 0 ? (
            // bottega: Link empty handoff dialog to Bottega Connect when Environments page is hidden.
            <ConnectHandoffEmptyNotice
              onClose={() => {
                if (view !== window) void window.desktopBridge?.revealWindow();
                onClose();
              }}
            />
          ) : (
            <RadioGroup
              aria-label={gt`Machine to continue on`}
              value={target?.environmentId ?? ""}
              disabled={handoffLink.linking}
              onValueChange={(value) => {
                setPicked(value as EnvironmentId);
                handoffLink.setLinkError(null);
              }}
            >
              {options.map((option) => (
                <label
                  key={option.environmentId}
                  className="flex items-start gap-2.5 text-sm has-data-disabled:text-muted-foreground"
                >
                  <Radio
                    className="mt-0.5"
                    value={option.environmentId}
                    disabled={option.reason !== null && !option.projectSelectionRequired}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                      <EnvironmentMachineIcon
                        kind={machines.get(option.environmentId) ?? "server"}
                        className="size-3.5 shrink-0"
                      />
                      <span className="truncate">
                        <Var>{option.label}</Var>
                      </span>
                    </span>
                    {option.reason === null ? null : (
                      <span className="text-muted-foreground text-xs">{option.reason}</span>
                    )}
                  </span>
                </label>
              ))}
              {/* bottega: Offer unlinked same-account Connect computers inline. */}
              <ConnectHandoffRadioOptions machines={handoffLink.linkable} />
            </RadioGroup>
          )}
          {/* bottega: Inline permission chooser when linking a same-account computer during handoff. */}
          {toLink !== undefined ? (
            <ConnectHandoffAccessPanel
              machineLabel={toLink.label}
              access={handoffLink.access}
              onChange={handoffLink.setAccess}
              disabled={handoffLink.linking}
            />
          ) : null}
          {project.picker}
          {handoffLink.linkError !== null ? (
            <p role="alert" className="mt-3 text-destructive text-xs">
              {handoffLink.linkError}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={handoffLink.linking} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (project.clone) project.clone(move);
              else move(project.projectId);
            }}
            disabled={
              handoffLink.linking ||
              target === undefined ||
              (needsProject && !project.projectId && !project.clone)
            }
          >
            {handoffLink.linking
              ? gt`Linking…`
              : project.clone
                ? gt`Add project and move`
                : toLink !== undefined
                  ? gt`Link and move to ${{ machine: toLink.label }}`
                  : chosen === undefined
                    ? gt`Move thread`
                    : gt`Move to ${{ machine: chosen.label }}`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
