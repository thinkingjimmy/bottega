/**
 * [INPUT]: The selected environment, its history scan, and the shared project importer.
 * [OUTPUT]: ProjectImportDialog, the import action in project settings.
 * [POS]: Runs an import in place and keeps the settings scope and keyboard focus on return.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useBlocker } from "@tanstack/react-router";
import { part, plural, useGT } from "gt-react";
import { DownloadIcon } from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../../components/ui/dialog";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { toastManager } from "../../components/ui/toast";
import { useProjectScans } from "../../onboarding/useProjectScans";
import type { WelcomeImportSelection } from "../../onboarding/welcomeState";
import { textDirection } from "../../textDirection";
import { ProjectImportList, ProjectImportProblems } from "./ProjectImportList";
import { useProjectImport, type ImportReport } from "./useProjectImport";

export function ProjectImportDialog({
  environmentId,
  environmentLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const busyRef = useRef(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (busyRef.current) {
          event.cancel();
          return;
        }
        if (next) setSession((current) => current + 1);
        setOpen(next);
      }}
    >
      <SharedTooltipTrigger
        side="bottom"
        disabled={open}
        render={<DialogTrigger render={<Button size="sm" variant="outline" />} />}
        label={
          <span className="flex flex-col gap-0.5">
            <span>{gt`Import projects and their threads`}</span>
            <span className="text-muted-foreground" dir={textDirection(environmentLabel)}>
              {environmentLabel}
            </span>
          </span>
        }
      >
        <DownloadIcon aria-hidden />
        {gt({ context: "verb, import projects" })`Import`}
      </SharedTooltipTrigger>
      <DialogPopup className="max-h-[min(40rem,85dvh)]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{gt`Import projects and their threads`}</DialogTitle>
          <DialogDescription>
            <span dir={textDirection(environmentLabel)}>{environmentLabel}</span>
          </DialogDescription>
        </DialogHeader>
        <ProjectImportForm
          key={session}
          environmentId={environmentId}
          busyRef={busyRef}
          onImported={() => setOpen(false)}
        />
      </DialogPopup>
    </Dialog>
  );
}

function ProjectImportForm({
  environmentId,
  busyRef,
  onImported,
}: {
  readonly environmentId: EnvironmentId;
  readonly busyRef: RefObject<boolean>;
  readonly onImported: () => void;
}) {
  const gt = useGT();
  const scans = useProjectScans([environmentId]);
  const [selection, setSelection] = useState<WelcomeImportSelection | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  useBlocker({ shouldBlockFn: () => busyRef.current, enableBeforeUnload: false });
  const projectImport = useProjectImport({
    scans,
    importSelection: selection,
    onImportSelectionChange: setSelection,
    busyRef,
    onDone: (result) => {
      if (result.problems.length > 0) {
        setReport(result);
        return;
      }
      toastManager.add({
        type: "success",
        title: gt`${plural({ count: result.importedProjectCount }, { one: part`${{ count: result.importedProjectCount }} project imported`, other: part`${{ count: result.importedProjectCount }} projects imported` })}`,
        description: gt`${plural({ count: result.importedThreadCount }, { one: part`${{ count: result.importedThreadCount }} thread`, other: part`${{ count: result.importedThreadCount }} threads` })}`,
      });
      onImported();
    },
  });
  const { isImporting } = projectImport;

  return (
    <>
      {report ? (
        <DialogPanel>
          <div role="alert">
            <ProjectImportProblems problems={report.problems} />
          </div>
        </DialogPanel>
      ) : (
        <div className="flex min-h-0 flex-col px-3.5">
          <ProjectImportList
            environmentId={environmentId}
            scan={scans[0]}
            projectImport={projectImport}
          />
        </div>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={isImporting} />}>
          {report ? gt({ context: "button, closes the dialog" })`Close` : gt`Cancel`}
        </DialogClose>
        <DialogAction
          disabled={
            isImporting ||
            !projectImport.canWrite ||
            (!report && projectImport.selected.length === 0)
          }
          onClick={() =>
            void (report ? projectImport.retryImport() : projectImport.importSelected())
          }
        >
          {isImporting
            ? gt`Importing…`
            : report
              ? gt`Try again`
              : gt({ context: "verb, import projects" })`Import`}
        </DialogAction>
      </DialogFooter>
    </>
  );
}
