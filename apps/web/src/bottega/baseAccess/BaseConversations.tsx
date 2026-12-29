/**
 * [INPUT]: A saved table selection and the list of available conversations.
 * [OUTPUT]: A removable composer reference on the chosen computer, without sending a message.
 * [POS]: Shared by the project editor and standalone Base documents.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useNavigate } from "@tanstack/react-router";
import type { SavedBaseSelection } from "@t3tools/client-runtime/bottega/base-access";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { attachSelection } from "./client";
import { selectedRowCount } from "./ScopeText";

type Props = SavedBaseSelection & { close: () => void };

export function BaseConversations({
  catalog,
  tableId,
  count,
  selectionId,
  endpoint,
  close,
}: Props) {
  const gt = useGT();
  const navigate = useNavigate();
  const { environments: machines } = useEnvironments();
  const threads = useQuietThreadShells();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const table = catalog.tables.find((t) => t.id === tableId);
  const label = [
    table?.events ? gt`Posts` : table?.name,
    catalog.label,
    machines.find((m) => m.environmentId === catalog.source.environmentId)?.label,
    count ? selectedRowCount(count, gt) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const add = async (thread: (typeof threads)[number]) => {
    setBusy(true);
    setFailed(false);
    try {
      const { environmentId, id: threadId } = thread;
      await attachSelection(
        environmentId,
        threadId,
        catalog.source,
        tableId,
        selectionId,
        label,
        endpoint,
      );
      close();
      await navigate({ to: "/$environmentId/$threadId", params: { environmentId, threadId } });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-col gap-2 overflow-auto p-4">
      <h2 className="text-sm font-medium">
        <T>Choose a conversation</T>
      </h2>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          <T>Could not verify access. Try again when connected.</T>
        </p>
      ) : null}
      {threads.map((thread) => (
        <Button
          key={thread.environmentId + thread.id}
          variant="ghost"
          className="shrink-0 justify-start"
          disabled={busy}
          onClick={() => void add(thread)}
        >
          <span className="truncate">{thread.title || gt`New thread`}</span>
          <span className="ms-auto text-xs text-muted-foreground">
            {machines.find((m) => m.environmentId === thread.environmentId)?.label}
          </span>
        </Button>
      ))}
      {!threads.length ? (
        <p>
          <T>Start a conversation to add a Base selection.</T>
        </p>
      ) : null}
    </div>
  );
}
export function BaseConversationDialog(props: Props) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <DialogPopup className="flex max-h-[80dvh] flex-col overflow-hidden">
        <DialogTitle className="sr-only">
          <T>Choose a conversation</T>
        </DialogTitle>
        <BaseConversations {...props} />
      </DialogPopup>
    </Dialog>
  );
}
