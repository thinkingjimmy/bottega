/**
 * [INPUT]: The pending request for one project and the existing grant on upgrade.
 * [OUTPUT]: A review of the requested scope and explicit grant, view-only or decline decisions.
 * [POS]: Replaces the project list in the same host dialog before access is granted.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledProjectChange,
  InstalledProjectChangeResult,
} from "@t3tools/contracts/bottega";
import { T, useGT } from "gt-react";
import { EyeIcon, FolderIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { DialogFooter, DialogPanel } from "~/components/ui/dialog";
import { AccessRules, WriteLimits } from "./WorkspaceAccess";
import { useEligibleProjects } from "./InstalledProjectPicker";

type Request = NonNullable<InstalledProjectChangeResult["pending"]>;

function RequestedAccess({ request }: { request: Request }) {
  const { read, write, writeLimits = [] } = request;
  // Only collapse matching, inclusive rules. Partial grants and exclusions must stay visible.
  if (
    read.length !== 1 ||
    read[0]?.directory !== "." ||
    read[0].effect !== "include" ||
    !write.every(
      (rule) =>
        rule.effect === "include" &&
        writeLimits.some((limit) => limit.directory === rule.directory),
    ) ||
    !writeLimits.every((limit) => write.some((rule) => rule.directory === limit.directory))
  ) {
    return (
      <div className="space-y-2">
        <AccessRules read={read} write={write} />
        <WriteLimits limits={writeLimits} write={write} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <EyeIcon className="size-4 shrink-0 text-muted-foreground" />
        <T>Read the entire project</T>
      </div>
      <WriteLimits limits={writeLimits} write={write} detailed />
    </div>
  );
}

export function InstalledProjectConsent({
  environmentId,
  request,
  busy,
  upgrade,
  onBack,
  onConfirm,
}: {
  environmentId: EnvironmentId;
  request: Request;
  busy: boolean;
  upgrade: boolean;
  onBack: () => void;
  onConfirm: (choice: Extract<InstalledProjectChange, { action: "confirm" }>["decision"]) => void;
}) {
  const gt = useGT();
  const projects = useEligibleProjects(environmentId);
  if (!upgrade && !projects?.some((project) => project.id === request.projectId)) {
    return (
      <>
        <DialogPanel>
          <p role="alert">{projects ? gt`Project unavailable` : <T>Loading…</T>}</p>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onBack}>
            <T>Back</T>
          </Button>
        </DialogFooter>
      </>
    );
  }
  const offerView = !upgrade && request.read.length > 0 && request.write.length > 0;
  return (
    <>
      <DialogPanel>
        <div className="space-y-5 text-sm">
          <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2">
            <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 wrap-anywhere font-medium" dir="auto">
              {request.projectName}
            </span>
            <Button variant="ghost-muted" size="xs" disabled={busy} onClick={onBack}>
              {upgrade ? <T>Back</T> : <T>Change</T>}
            </Button>
          </div>
          {upgrade ? (
            <div className="space-y-2">
              <p className="text-xs font-medium">
                <T>Current access</T>
              </p>
              {request.currentRead.length ? (
                <AccessRules read={request.currentRead} write={request.currentWrite} />
              ) : (
                <T>No access</T>
              )}
            </div>
          ) : null}
          <div className="space-y-2">
            {upgrade ? (
              <p className="text-xs font-medium">
                <T>Additional access</T>
              </p>
            ) : null}
            <RequestedAccess request={request} />
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button
          variant="ghost"
          className="sm:me-auto"
          disabled={busy}
          onClick={() => onConfirm("decline")}
        >
          {upgrade ? <T>Keep current access</T> : <T>Decline</T>}
        </Button>
        {offerView ? (
          <Button variant="outline" disabled={busy} onClick={() => onConfirm("view")}>
            <T>Allow viewing only</T>
          </Button>
        ) : null}
        <Button disabled={busy} onClick={() => onConfirm("allow")}>
          {offerView ? <T>Allow read and write</T> : <T>Allow</T>}
        </Button>
      </DialogFooter>
    </>
  );
}
