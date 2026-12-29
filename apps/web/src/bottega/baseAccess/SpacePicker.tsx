/**
 * [INPUT]: The current composer, its connected computers and Space's visible tables.
 * [OUTPUT]: Composer picker state and insertion of a Base reference from the menu or local drag.
 * [POS]: Resolves the source on this client without including its data in the chat draft.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as SecureRandom from "effect/crypto/SecureRandom";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { pickBaseTable, type BaseCandidate } from "@t3tools/client-runtime/bottega/base-access";
import type { ComposerContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { useGT, T } from "gt-react";
import { useState, type DragEvent } from "react";
import { Button } from "~/components/ui/button";
import { Dialog, DialogPanel, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { toastManager } from "~/components/ui/toast";
import { useEnvironments } from "~/state/environments";
import type { SpaceItem } from "../space/spaceFeed.logic";
import { useSpaceCatalog } from "../space/useSpaceCatalog";
import { baseClient } from "./client";

function candidate(item: SpaceItem, device?: string): BaseCandidate[] {
  if (item.kind === "artifact" || !item.tableId) return [];
  const app = item.kind === "appData";
  return [
    {
      id: item.id,
      environmentId: item.environmentId,
      tableId: item.tableId,
      name:
        app && item.appId === "x-reader" && item.tableName === "x_history"
          ? "X"
          : (item.tableName ?? item.title),
      label: [
        device ?? item.environmentLabel,
        app ? item.datasetName : item.projectName,
        item.title,
      ]
        .filter(Boolean)
        .join(" · "),
      target: app
        ? { kind: "appData", dataId: item.dataId }
        : { kind: "project", projectId: item.projectId },
    },
  ];
}
export function useBaseCandidates() {
  const { items } = useSpaceCatalog();
  const { environments } = useEnvironments();
  return items.flatMap((t) =>
    candidate(t, environments.find((m) => m.environmentId === t.environmentId)?.label),
  );
}
const mime = "application/x-bottega-base-table";
let drag: { id: string; item: BaseCandidate } | undefined;
export function tableDrag(item: SpaceItem) {
  const [source] = candidate(item);
  if (!source) return {};
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      drag = { id: SecureRandom.uuidV4Unsafe(), item: source };
      event.dataTransfer.setData(mime, drag.id);
      event.dataTransfer.effectAllowed = "copy";
    },
    onDragEnd: () => {
      drag = undefined;
    },
  };
}
type Insert = (ref: ComposerContextReference) => void;
const pick = async (thread: ScopedThreadRef, item: BaseCandidate) => {
  const [mini, pro] = await Promise.all([
    baseClient(thread.environmentId),
    baseClient(EnvironmentId.make(item.environmentId)),
  ]);
  return pickBaseTable(mini, thread.threadId, pro, item);
};
export function useSpacePicker(
  thread: ScopedThreadRef,
  enabled: boolean,
  insertReferences: (refs: readonly ComposerContextReference[]) => boolean,
) {
  const gt = useGT();
  const [show, setShow] = useState(false);
  const insert = (ref: ComposerContextReference) => insertReferences([ref]);
  const drop = (event: DragEvent) => {
    if (!enabled || !drag || !event.dataTransfer.types.includes(mime)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "drop" && event.dataTransfer.getData(mime) === drag.id) {
      void pick(thread, drag.item).then(insert, () =>
        toastManager.add({ type: "error", title: gt`Could not add this table.` }),
      );
      drag = undefined;
    }
    return true;
  };
  return {
    open: enabled ? () => setShow(true) : undefined,
    drop,
    picker:
      enabled && show ? (
        <SpacePicker thread={thread} insert={insert} close={() => setShow(false)} />
      ) : null,
  };
}
function SpacePicker({
  thread,
  insert,
  close,
}: {
  thread: ScopedThreadRef;
  insert: Insert;
  close: () => void;
}) {
  const gt = useGT();
  const items = useBaseCandidates();
  const [query, search] = useState("");
  const [error, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const filtered = items.filter((t) =>
    t.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const select = async (item: BaseCandidate) => {
    setBusy(true);
    fail(false);
    try {
      insert(await pick(thread, item));
      close();
    } catch {
      fail(true);
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogPopup>
        <DialogTitle>
          <T>Add from Space</T>
        </DialogTitle>
        <DialogPanel className="max-h-[65vh]">
          <div className="flex flex-col gap-2">
            <Input
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={gt`Search tables`}
            />
            {error ? (
              <p role="alert">
                <T>Could not add this table.</T>
              </p>
            ) : null}
            <div className="min-h-0 overflow-auto">
              {filtered.map((t) => (
                <Button
                  key={t.id}
                  variant="ghost"
                  className="w-full justify-start"
                  disabled={busy}
                  onClick={() => void select(t)}
                >
                  <span className="truncate">{t.label}</span>
                </Button>
              ))}
              {!filtered.length ? (
                <p className="py-3 text-sm text-muted-foreground">
                  <T>No visible tables</T>
                </p>
              ) : null}
            </div>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
