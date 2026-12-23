/**
 * [INPUT]: The selected message and the thread's checkpoint data.
 * [OUTPUT]: The anchored edit confirmation and its timeline context.
 * [POS]: Lets the user choose which changes to rewind when sending an edit.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { rewindFileRestore } from "@t3tools/client-runtime/state/thread-repositories";
import { T } from "gt-react";
import { useId, useRef } from "react";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverClose,
  type PopoverCreateHandle,
  PopoverPopup,
  PopoverTitle,
} from "~/components/ui/popover";
import { findRevertCheckpoint } from "@t3tools/client-runtime/state/thread-checkpoints";
import { filesystemEnvironment } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import type { MessageEditTarget } from "./useMessageEdit";

export type MessageEditPopoverHandle = ReturnType<typeof PopoverCreateHandle<MessageEditTarget>>;

export interface MessageEditControls {
  readonly handle: MessageEditPopoverHandle;
  readonly disabled: boolean;
  readonly messageId: MessageId | null;
  readonly attach: (element: HTMLDivElement | null) => void;
}

interface MessageEditPopoverProps {
  readonly handle: MessageEditPopoverHandle;
  readonly environmentId: EnvironmentId;
  readonly worktreePath: string | null;
  readonly taskFolderPath: string | null;
  readonly projection: Pick<
    OrchestrationV2ThreadProjection,
    "checkpoints" | "checkpointScopes"
  > | null;
  readonly onEdit: (target: MessageEditTarget, restoreFiles: boolean) => void;
}

export function MessageEditPopover(props: MessageEditPopoverProps) {
  const confirmed = useRef(false);
  return (
    <Popover
      handle={props.handle}
      onOpenChange={(open) => {
        if (open) confirmed.current = false;
      }}
    >
      {({ payload }) =>
        payload ? (
          <MessageEditConfirmation
            {...props}
            target={payload}
            restoreFocus={() => !confirmed.current}
            onEdit={(target, restoreFiles) => {
              confirmed.current = true;
              props.handle.close();
              props.onEdit(target, restoreFiles);
            }}
          />
        ) : null
      }
    </Popover>
  );
}

function MessageEditConfirmation(
  props: MessageEditPopoverProps & { target: MessageEditTarget; restoreFocus: () => boolean },
) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();
  const checkpoint = findRevertCheckpoint(props.projection, props.target.turnCount);
  const taskFolder = useEnvironmentQuery(
    checkpoint?.status === "missing" && props.taskFolderPath !== null
      ? filesystemEnvironment.taskFolder({
          environmentId: props.environmentId,
          input: { worktreePath: props.taskFolderPath },
        })
      : null,
  );
  const fileRestore =
    props.projection === null || props.worktreePath === null
      ? null
      : rewindFileRestore({
          projection: props.projection,
          checkpoint,
          taskFolder: taskFolder.data?.taskFolder,
        });

  const confirm = (restoreFiles: boolean) => props.onEdit(props.target, restoreFiles);
  return (
    <PopoverPopup
      align="end"
      side="top"
      shadow={false}
      initialFocus={cancelRef}
      finalFocus={props.restoreFocus}
      aria-describedby={descriptionId}
      data-edit-message-confirm
    >
      <div className="w-[min(26rem,calc(100vw-4rem))] space-y-3">
        <div className="space-y-2">
          <PopoverTitle>
            <T>Edit from here?</T>
          </PopoverTitle>
          <div id={descriptionId} className="space-y-2 text-sm text-muted-foreground">
            <p>
              <T>Sending your edit replaces this message and removes the turns that follow.</T>
            </p>
            {fileRestore !== null ? (
              <p>
                <T>Reverting files also undoes your edits in this thread’s worktree.</T>
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <PopoverClose render={<Button ref={cancelRef} variant="outline" />}>
            <T>Cancel</T>
          </PopoverClose>
          <Button
            variant="destructive-outline"
            disabled={fileRestore === null}
            onClick={() => confirm(true)}
          >
            {fileRestore === "repositories" ? (
              <T>Revert repositories too</T>
            ) : (
              <T>Revert files too</T>
            )}
          </Button>
          <Button onClick={() => confirm(false)}>
            <T>Revert and keep changes</T>
          </Button>
        </div>
      </div>
    </PopoverPopup>
  );
}
