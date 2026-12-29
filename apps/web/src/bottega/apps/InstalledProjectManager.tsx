/**
 * [INPUT]: An installed project package and its owning computer.
 * [OUTPUT]: Directory card, project switcher and consent for one project at a time.
 * [POS]: Shared by the Apps directory, install confirmation and desktop App menu.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledProjectChange,
  InstalledProjectChangeResult,
  InstalledProjectSummary,
} from "@t3tools/contracts/bottega";
import { Link } from "@tanstack/react-router";
import { T, Var, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  FolderOpenIcon,
  HistoryIcon,
  Link2OffIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { useContext, useState } from "react";
import { Button, InlineButton } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { MenuItem } from "~/components/ui/menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Spinner } from "~/components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useEnvironmentLabel } from "~/state/environments";
import { InstalledAppCard, InstalledAppIcon } from "./InstalledAppCard";
import { InstalledProjectPicker } from "./InstalledProjectPicker";
import { InstalledProjectConsent } from "./InstalledProjectConsent";
import { installedAppsChangeProject, runAppCommand } from "./appRpc";
import { useAppReleaseError } from "./useAppReleaseError";

type Binding = InstalledProjectSummary["bindings"][number];
type Removal = Extract<InstalledProjectChange, { action: "unbind" | "uninstall" | "rollback" }>;
type Step =
  | { action: "projects" }
  | { action: "choose" }
  | { action: "review"; pending: NonNullable<InstalledProjectChangeResult["pending"]> }
  | Removal;

function BindingStatus({ binding }: { binding: Binding }) {
  if (!binding.canRead) return <T>This version needs new read access.</T>;
  return binding.canWrite ? <T>Read and write</T> : <T>View only</T>;
}

export function InstalledProjectManager({
  app,
  environmentId,
  environmentLabel,
  onChange,
  initiallyOpen = false,
  currentBindingId,
  onClose,
}: {
  readonly app: InstalledProjectSummary;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel?: string | undefined;
  readonly onChange?: (value: InstalledProjectSummary | undefined) => void;
  readonly initiallyOpen?: boolean;
  readonly currentBindingId?: string;
  readonly onClose?: () => void;
}) {
  const gt = useGT();
  const message = useAppReleaseError();
  const registry = useContext(RegistryContext);
  const computer = useEnvironmentLabel(environmentId);
  const hostLabel = environmentLabel ?? computer;
  const { installationId, snapshotId, bindings, canManage } = app;
  const ref = { installationId, snapshotId };
  const single = bindings.length === 1 ? bindings[0] : undefined;
  const other = app.snapshots.find((item) => item.snapshotId !== snapshotId);
  const selectionOnly = currentBindingId !== undefined;
  const [step, setStep] = useState<Step | null>(
    selectionOnly || initiallyOpen ? { action: bindings.length ? "projects" : "choose" } : null,
  );
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  function show(next: Step | null) {
    setQuery("");
    setError(null);
    setStep(next);
    if (!next) onClose?.();
  }

  async function change(input: InstalledProjectChange, next: Step | null = null) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await runAppCommand(registry, installedAppsChangeProject, {
        environmentId,
        input,
      });
      show(result.pending ? { action: "review", pending: result.pending } : next);
      if (result.installation || input.action === "uninstall") onChange?.(result.installation);
    } catch (cause) {
      setError(message(cause, gt`Could not update this App.`));
      // The server may have consumed or expired the one-use consent ticket.
      if (input.action === "confirm" || input.action === "cancel")
        setStep({ action: bindings.length ? "projects" : "choose" });
    }
    setBusy(false);
  }

  function close() {
    if (busy) return;
    if (step?.action === "review") {
      void change({ ...ref, action: "cancel", ticket: step.pending.ticket });
    } else show(null);
  }

  function prepare(projectId: ProjectId) {
    if (!step) show({ action: "projects" });
    void change({ ...ref, action: "prepare", projectId });
  }

  function openBinding(binding: Binding) {
    if (canManage && (binding.pendingRead.length || binding.pendingWrite.length)) {
      return (
        <Button
          variant="outline"
          size="compact"
          disabled={busy}
          onClick={() => prepare(binding.projectId)}
        >
          <T>Review access</T>
        </Button>
      );
    }
    // With no pending request, managers can revisit declined reads in WorkspaceGate.
    // The host still waits for access before mounting the App.
    if (!binding.canRead && !canManage) return null;
    return (
      <Button
        variant="outline"
        size="compact"
        className="min-w-15"
        disabled={busy}
        render={
          <Link
            to="/apps/installed/$installationId"
            params={{ installationId }}
            search={{ environmentId, bindingId: binding.bindingId }}
          />
        }
        onClick={onClose}
      >
        <T>Open</T>
      </Button>
    );
  }
  const picker = step?.action === "choose";
  const reviewing = step?.action === "review";
  const list = step?.action === "projects";
  const term = query.trim().toLowerCase();
  const matches =
    term && bindings.length > 1
      ? bindings.filter((b) => b.projectName.toLowerCase().includes(term))
      : bindings;
  const upgrade = reviewing && bindings.some((b) => b.projectId === step.pending.projectId);
  const description = picker || list ? hostLabel : (app.repo ?? app.packageId);
  const menuTitle =
    step?.action === "rollback" ? (
      <T>Restore the previous version?</T>
    ) : step?.action === "unbind" ? (
      <T>Unlink this project?</T>
    ) : (
      <T>
        Uninstall <Var>{app.name}</Var>?
      </T>
    );
  return (
    <>
      {!selectionOnly ? (
        <InstalledAppCard
          app={app}
          computer={hostLabel}
          subtitle={
            single ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <InlineButton
                  tone="muted"
                  className="min-w-0 shrink"
                  onClick={() => show({ action: "projects" })}
                >
                  <FolderIcon className="size-3.5 shrink-0" />
                  <span className="truncate" dir="auto">
                    {single.projectName}
                  </span>
                  <ChevronDownIcon className="size-3.5 shrink-0" />
                </InlineButton>
                <span aria-hidden>·</span>
                <span className="truncate">
                  {environmentLabel ?? <BindingStatus binding={single} />}
                </span>
              </div>
            ) : !bindings.length && !canManage ? (
              <T>Manage access on a device with full permissions.</T>
            ) : (
              environmentLabel
            )
          }
          action={
            single ? (
              openBinding(single)
            ) : canManage || bindings.length ? (
              <Button
                variant="outline"
                size="compact"
                onClick={() => show({ action: bindings.length ? "projects" : "choose" })}
              >
                <T>Choose a project</T>
              </Button>
            ) : null
          }
        >
          {bindings.length ? (
            <MenuItem onClick={() => show({ action: "projects" })}>
              <FolderOpenIcon />
              <T>Manage projects</T>
            </MenuItem>
          ) : null}
          {canManage && other ? (
            <MenuItem
              onClick={() =>
                show({ ...ref, action: "rollback", targetSnapshotId: other.snapshotId })
              }
            >
              <HistoryIcon />
              <T>
                Roll back to v<Var>{other.version}</Var>
              </T>
            </MenuItem>
          ) : null}
          {canManage ? (
            <MenuItem variant="destructive" onClick={() => show({ ...ref, action: "uninstall" })}>
              <Trash2Icon />
              <T>Uninstall App</T>
            </MenuItem>
          ) : null}
        </InstalledAppCard>
      ) : null}
      <Dialog
        open={!!step && (list || canManage)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogPopup
          className={reviewing ? "max-w-[470px]" : "max-w-[432px]"}
          bottomStickOnMobile={false}
          showCloseButton={!busy}
        >
          <DialogHeader>
            <div className="flex items-center gap-3 me-6">
              <InstalledAppIcon app={app} />
              <div className="min-w-0">
                <DialogTitle>
                  {picker || list ? (
                    <T>Choose a project</T>
                  ) : reviewing ? (
                    <T>Review access</T>
                  ) : (
                    menuTitle
                  )}
                </DialogTitle>
                <DialogDescription className="mt-0.5">
                  <span className="block truncate text-xs">
                    <bdi>{app.name}</bdi>
                    {description ? (
                      <>
                        {" "}
                        · <bdi>{description}</bdi>
                      </>
                    ) : null}
                  </span>
                </DialogDescription>
              </div>
              {busy ? <Spinner className="size-4" /> : null}
            </div>
          </DialogHeader>
          {error ? (
            <p role="alert" className="px-6 pb-3 text-xs text-destructive">
              {error}
            </p>
          ) : null}
          {picker ? (
            <InstalledProjectPicker
              environmentId={environmentId}
              bindings={bindings}
              busy={busy}
              onSelect={prepare}
              onClose={close}
              onCancel={() => show(bindings.length ? { action: "projects" } : null)}
            />
          ) : reviewing ? (
            <InstalledProjectConsent
              environmentId={environmentId}
              request={step.pending}
              busy={busy}
              upgrade={upgrade}
              onBack={() =>
                void change(
                  { ...ref, action: "cancel", ticket: step.pending.ticket },
                  { action: upgrade ? "projects" : "choose" },
                )
              }
              onConfirm={(decision) =>
                void change(
                  { ...ref, action: "confirm", ticket: step.pending.ticket, decision },
                  selectionOnly ? { action: "projects" } : null,
                )
              }
            />
          ) : list ? (
            <>
              {bindings.length > 1 ? (
                <div className="px-6 pt-1 pb-2">
                  <InputGroup>
                    <InputGroupAddon>
                      <SearchIcon />
                    </InputGroupAddon>
                    <InputGroupInput
                      type="search"
                      aria-label={gt`Search projects`}
                      placeholder={gt`Search projects`}
                      autoFocus
                      value={query}
                      onValueChange={setQuery}
                      readOnly={busy}
                    />
                  </InputGroup>
                </div>
              ) : null}
              <DialogPanel>
                <div className="space-y-1">
                  {!matches.length ? (
                    <div role="status" className="py-6 text-center text-sm text-muted-foreground">
                      <T>No matching projects.</T>
                    </div>
                  ) : null}
                  {matches.map((b) => (
                    <div
                      key={b.bindingId}
                      className="flex min-w-0 items-center gap-2 py-1.5 text-sm"
                    >
                      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="wrap-anywhere" dir="auto">
                            {b.projectName}
                          </span>
                          {b.bindingId === currentBindingId ? (
                            <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                          ) : null}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <BindingStatus binding={b} />
                        </div>
                      </div>
                      {openBinding(b)}
                      {canManage && !selectionOnly ? (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="ghost-muted"
                                size="icon-xs"
                                aria-label={gt`Unlink`}
                                disabled={busy}
                                onClick={() =>
                                  show({ ...ref, action: "unbind", bindingId: b.bindingId })
                                }
                              />
                            }
                          >
                            <Link2OffIcon />
                          </TooltipTrigger>
                          <TooltipPopup>
                            <T>Unlink</T>
                          </TooltipPopup>
                        </Tooltip>
                      ) : null}
                    </div>
                  ))}
                </div>
              </DialogPanel>
              {canManage ? (
                <DialogFooter className="sm:justify-start">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    className="-ms-2"
                    onClick={() => show({ action: "choose" })}
                  >
                    <PlusIcon />
                    <T>Link another project</T>
                  </Button>
                </DialogFooter>
              ) : null}
            </>
          ) : step ? (
            <>
              <DialogPanel>
                <div className="text-sm">
                  {step.action === "unbind" ? (
                    <>
                      <p className="truncate font-medium" dir="auto">
                        {bindings.find((b) => b.bindingId === step.bindingId)?.projectName}
                      </p>
                      <T>
                        Unlinking removes read access and this project’s App entry. Files and drafts
                        stay in the project.
                      </T>
                    </>
                  ) : (
                    <T>Project files and saved drafts will be kept.</T>
                  )}
                </div>
              </DialogPanel>
              <DialogFooter>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => show(step.action === "unbind" ? { action: "projects" } : null)}
                >
                  <T>Cancel</T>
                </Button>
                <Button
                  variant={step.action === "rollback" ? "default" : "destructive"}
                  disabled={busy}
                  onClick={() => void change(step)}
                >
                  {step.action === "unbind" ? (
                    <T>Unlink</T>
                  ) : step.action === "rollback" ? (
                    <>
                      <T>Restore</T> v{other?.version}
                    </>
                  ) : (
                    <T>Uninstall</T>
                  )}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogPopup>
      </Dialog>
    </>
  );
}
