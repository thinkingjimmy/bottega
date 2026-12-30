/**
 * [INPUT]: Target environment ID/label, template metadata, and `previewInstall`/`install`/`previewUpdate`/`applyUpdate`/`uninstall` RPC commands.
 * [OUTPUT]: Glass confirmation dialogs (18px radius) for installing, updating (including security-blocked updates), and uninstalling official Open Artifact templates.
 * [POS]: Lifecycle confirmation layer triggered from `SpaceTemplatesPage` and its 3rd-column detail panel.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledTemplateRecord,
  OpenArtifactTemplatesPreviewInstallResult,
  OpenArtifactTemplatesPreviewUpdateResult,
  OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import { T, useGT, useMessages } from "gt-react";
import { ShieldAlertIcon, ShieldCheckIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { SPACE_TYPE_META, SpaceTypeIcon } from "../spaceTypes";
import { extractTemplateError } from "./templateForm.logic";
import { useTemplateLifecycleCommands } from "./useSpaceTemplates";

export interface TemplateInstallDialogTarget {
  readonly kind: "install";
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly entryKey: string;
  readonly displayName: string;
  readonly version: string;
  readonly base: OpenArtifactTypeId;
  readonly repo: string;
}

export interface TemplateUpdateDialogTarget {
  readonly kind: "update";
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly templateId: string;
  readonly displayName: string;
  readonly fromVersion: string;
  readonly base: OpenArtifactTypeId;
}

export interface TemplateUninstallDialogTarget {
  readonly kind: "uninstall";
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly templateId: string;
  readonly displayName: string;
}

export type TemplateLifecycleDialogTarget =
  | TemplateInstallDialogTarget
  | TemplateUpdateDialogTarget
  | TemplateUninstallDialogTarget;

export function TemplateInstallDialog({
  target,
  onClose,
  onInstalled,
}: {
  readonly target: TemplateInstallDialogTarget;
  readonly onClose: () => void;
  readonly onInstalled: (record: InstalledTemplateRecord) => void;
}) {
  const gt = useGT();
  const translate = useMessages();
  const commands = useTemplateLifecycleCommands();
  const previewInstall = commands.previewInstall;

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<OpenArtifactTemplatesPreviewInstallResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads staged package security preview when install dialog opens
  useEffect(() => {
    let cancelled = false;
    void previewInstall({
      environmentId: target.environmentId,
      input: { entryKey: target.entryKey },
    })
      .then((result) => {
        if (!cancelled) {
          setPreview(result);
          setLoading(false);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          const parsed = extractTemplateError(cause);
          setPreviewError(
            parsed.message ?? gt`Could not preview this template package. Try again.`,
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [gt, previewInstall, target.entryKey, target.environmentId]);

  const effectiveBase = preview?.base ?? target.base;
  const baseMeta = SPACE_TYPE_META[effectiveBase];
  const canConfirm =
    !loading && !installing && preview !== null && preview.allowed && Boolean(preview.sha256);

  async function handleConfirm() {
    if (!canConfirm || !preview?.sha256) return;
    setInstalling(true);
    setInstallError(null);
    try {
      const result = await commands.install({
        environmentId: target.environmentId,
        input: { sha256: preview.sha256 },
      });
      toastManager.add({
        type: "success",
        title: gt`Installed "${{ name: target.displayName }}" on ${{ host: target.environmentLabel }}`,
      });
      onInstalled(result.installed);
    } catch (cause) {
      const parsed = extractTemplateError(cause);
      setInstallError(parsed.message ?? gt`Could not install this template. Try again.`);
      setInstalling(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !installing) onClose();
      }}
    >
      <DialogPopup className="max-w-lg" showCloseButton={!installing}>
        <DialogHeader>
          <DialogTitle>
            {gt`Install "${{ name: target.displayName }}" on ${{ host: target.environmentLabel }}`}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {loading ? (
            <div className="flex items-center gap-2.5 py-6 text-sm text-muted-foreground">
              <Spinner />
              <T>Downloading and scanning package for scripts and external links…</T>
            </div>
          ) : previewError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg bg-destructive/8 p-3 text-sm text-destructive-foreground dark:bg-destructive/16"
            >
              <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p className="min-w-0 wrap-anywhere">{previewError}</p>
            </div>
          ) : preview && !preview.allowed ? (
            <div
              role="alert"
              data-template-install-blocked=""
              className="flex flex-col gap-2 rounded-lg bg-destructive/8 p-3.5 text-sm text-destructive-foreground dark:bg-destructive/16"
            >
              <div className="flex items-center gap-2 font-medium">
                <ShieldAlertIcon aria-hidden className="size-4 shrink-0" />
                <T>Blocked by pure-template safety check</T>
              </div>
              <p className="text-xs leading-relaxed opacity-90">
                {preview.reasonMessage ??
                  gt`This package did not pass Bottega's pure-template safety check and cannot be installed.`}
              </p>
            </div>
          ) : preview ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-2.5 rounded-lg bg-success/8 px-3 py-2.5 text-xs text-success-foreground dark:bg-success/16">
                <ShieldCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                <p className="leading-relaxed">
                  {effectiveBase === "slides" ? (
                    <T>
                      Pure-template scan passed. Contains no scripts, custom pages, or other
                      external links; Slides templates may load Google Fonts over HTTPS.
                    </T>
                  ) : (
                    <T>
                      Pure-template scan passed. Contains no scripts, custom pages, or external
                      links.
                    </T>
                  )}
                </p>
              </div>

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">
                  <T>Source repository</T>
                </dt>
                <dd className="min-w-0 truncate font-mono text-xs leading-5 text-foreground">
                  {target.repo}
                </dd>
                <dt className="text-muted-foreground">
                  <T>Version</T>
                </dt>
                <dd className="font-mono text-xs leading-5 text-foreground">v{preview.version}</dd>
                <dt className="text-muted-foreground">
                  <T>Built-in editor</T>
                </dt>
                <dd>
                  <span
                    className={cn(
                      "inline-flex h-5 items-center gap-1 rounded px-1.5 text-xs font-medium",
                      baseMeta.washClass,
                    )}
                  >
                    <SpaceTypeIcon type={effectiveBase} className="size-3" strokeWidth={1.75} />
                    {translate(baseMeta.label)}
                  </span>
                </dd>
                <dt className="text-muted-foreground">
                  <T>Computer</T>
                </dt>
                <dd className="text-foreground">{target.environmentLabel}</dd>
              </dl>

              <p className="text-xs leading-relaxed text-muted-foreground">
                <T>
                  Install counts are disabled. Bottega fetches this template only from the official
                  GitHub repository and never contacts open-artifacts.ai.
                </T>
              </p>

              {installError ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {installError}
                </p>
              ) : null}
            </div>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={installing}>
            {preview && !preview.allowed ? <T>Close</T> : <T>Cancel</T>}
          </Button>
          {preview?.allowed ? (
            <Button type="button" disabled={!canConfirm} onClick={() => void handleConfirm()}>
              {installing ? <Spinner /> : null}
              <T>Confirm install</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function TemplateUpdateDialog({
  target,
  onClose,
  onUpdated,
}: {
  readonly target: TemplateUpdateDialogTarget;
  readonly onClose: () => void;
  readonly onUpdated: (record: InstalledTemplateRecord) => void;
}) {
  const gt = useGT();
  const commands = useTemplateLifecycleCommands();
  const previewUpdate = commands.previewUpdate;

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<OpenArtifactTemplatesPreviewUpdateResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads staged update security preview when update dialog opens
  useEffect(() => {
    let cancelled = false;
    void previewUpdate({
      environmentId: target.environmentId,
      input: { id: target.templateId },
    })
      .then((result) => {
        if (!cancelled) {
          setPreview(result);
          setLoading(false);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          const parsed = extractTemplateError(cause);
          setPreviewError(
            parsed.message ?? gt`Could not check for updates to this template. Try again.`,
          );
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [gt, previewUpdate, target.environmentId, target.templateId]);

  const effectiveBase = preview?.base ?? target.base;
  const canConfirm =
    !loading &&
    !applying &&
    preview !== null &&
    preview.allowed &&
    preview.upToDate !== true &&
    Boolean(preview.sha256);

  async function handleConfirm() {
    if (!canConfirm || !preview?.sha256) return;
    setApplying(true);
    setApplyError(null);
    try {
      const result = await commands.applyUpdate({
        environmentId: target.environmentId,
        input: { id: target.templateId, sha256: preview.sha256 },
      });
      toastManager.add({
        type: "success",
        title: gt`Updated "${{ name: target.displayName }}" to v${{ version: result.installed.version }}`,
      });
      onUpdated(result.installed);
    } catch (cause) {
      // Re-read authoritative installed state so ambiguous failures never falsely assume unchanged version.
      commands.refreshInstalled(target.environmentId);
      const parsed = extractTemplateError(cause);
      const definitelyUnchanged =
        parsed.code === "incompatible" ||
        parsed.code === "invalid_request" ||
        parsed.code === "not_found";
      setApplyError(
        parsed.message ??
          (definitelyUnchanged
            ? gt`Could not apply this update. Your previous version is unchanged.`
            : gt`Could not confirm whether this update completed. Refreshing installed templates on ${{ host: target.environmentLabel }}.`),
      );
      setApplying(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !applying) onClose();
      }}
    >
      <DialogPopup className="max-w-lg" showCloseButton={!applying}>
        <DialogHeader>
          <DialogTitle>
            {preview && !preview.allowed ? (
              <T>Update blocked by safety check</T>
            ) : (
              gt`Update "${{ name: target.displayName }}"`
            )}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {loading ? (
            <div className="flex items-center gap-2.5 py-6 text-sm text-muted-foreground">
              <Spinner />
              <T>Checking the latest version and running safety scan…</T>
            </div>
          ) : previewError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg bg-destructive/8 p-3 text-sm text-destructive-foreground dark:bg-destructive/16"
            >
              <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p className="min-w-0 wrap-anywhere">{previewError}</p>
            </div>
          ) : preview && !preview.allowed ? (
            <div role="alert" data-template-update-blocked="" className="flex flex-col gap-3">
              <div className="flex items-start gap-2.5 rounded-lg bg-destructive/8 p-3.5 text-sm text-destructive-foreground dark:bg-destructive/16">
                <ShieldAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-medium">
                    {gt`v${{ from: preview.fromVersion }} → v${{ to: preview.toVersion }} did not pass pure-template verification`}
                  </p>
                  <p className="text-xs leading-relaxed opacity-90">
                    {preview.reasonMessage ??
                      gt`The new version contains scripts or external resources that are not permitted.`}
                  </p>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {gt`Your current version (v${{ version: preview.fromVersion }}) on ${{ host: target.environmentLabel }} remains intact and ready to use.`}
              </p>
            </div>
          ) : preview?.upToDate ? (
            <p className="text-sm text-muted-foreground">
              {gt`"${{ name: target.displayName }}" is already up to date (v${{ version: preview.fromVersion }}).`}
            </p>
          ) : preview ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Badge variant="secondary">
                  <span className="font-mono">v{preview.fromVersion}</span>
                </Badge>
                <span aria-hidden className="text-xs text-muted-foreground">
                  →
                </span>
                <Badge variant="info">
                  <span className="font-mono">v{preview.toVersion}</span>
                </Badge>
                <span className="text-xs text-muted-foreground">· {target.environmentLabel}</span>
              </div>

              <div className="flex items-start gap-2.5 rounded-lg bg-success/8 px-3 py-2.5 text-xs text-success-foreground dark:bg-success/16">
                <ShieldCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                <p className="leading-relaxed">
                  {effectiveBase === "slides" ? (
                    <T>
                      Pure-template scan passed. Slides templates may load Google Fonts over HTTPS;
                      your current version stays intact if this update is cancelled or interrupted.
                    </T>
                  ) : (
                    <T>
                      Pure-template scan passed. Your current version stays intact if this update is
                      cancelled or interrupted.
                    </T>
                  )}
                </p>
              </div>

              {preview.changes && preview.changes.summary.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    <T>Changes in this version</T>
                  </p>
                  <ul className="list-disc space-y-1 pl-4 text-sm text-foreground">
                    {preview.changes.summary.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {applyError ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {applyError}
                </p>
              ) : null}
            </div>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={applying}>
            {preview && (!preview.allowed || preview.upToDate) ? <T>Close</T> : <T>Cancel</T>}
          </Button>
          {preview?.allowed && !preview.upToDate ? (
            <Button type="button" disabled={!canConfirm} onClick={() => void handleConfirm()}>
              {applying ? <Spinner /> : null}
              <T>Confirm update</T>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function TemplateUninstallDialog({
  target,
  onClose,
  onUninstalled,
}: {
  readonly target: TemplateUninstallDialogTarget;
  readonly onClose: () => void;
  readonly onUninstalled: () => void;
}) {
  const gt = useGT();
  const commands = useTemplateLifecycleCommands();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (removing) return;
    setRemoving(true);
    setError(null);
    try {
      await commands.uninstall({
        environmentId: target.environmentId,
        input: { id: target.templateId },
      });
      toastManager.add({
        type: "info",
        title: gt`Uninstalled "${{ name: target.displayName }}" from ${{ host: target.environmentLabel }}`,
      });
      onUninstalled();
    } catch (cause) {
      const parsed = extractTemplateError(cause);
      setError(parsed.message ?? gt`Could not uninstall this template. Try again.`);
      setRemoving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !removing) onClose();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!removing}>
        <DialogHeader>
          <DialogTitle>
            {gt`Uninstall "${{ name: target.displayName }}" from ${{ host: target.environmentLabel }}?`}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-2.5 text-sm text-muted-foreground">
            <p>
              <T>
                Uninstalling a template does not affect creations you already made. Existing
                artifacts can still be viewed, edited, commented on, and exported.
              </T>
            </p>
            <p>
              <T>
                You will no longer be able to start new creations with this template on this
                computer until you install it again.
              </T>
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={removing}>
            <T>Cancel</T>
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={removing}
            onClick={() => void handleConfirm()}
          >
            {removing ? <Spinner /> : <Trash2Icon aria-hidden />}
            <T>Uninstall</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
