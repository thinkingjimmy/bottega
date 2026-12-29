/**
 * [INPUT]: Public packageId, optional exact version, primary/target environmentId, and optional injectable backend for browser tests.
 * [OUTPUT]: Bottega-rendered Install Confirmation screen displaying the release repository, publisher, version, site scope, isolated dataset binding, and explicit Install/Update/Cancel actions.
 * [POS]: Native confirmation screen opened by `bottega://apps/install/<pkg>` deep links or pasted links in Apps; never auto-installs or pre-grants web observation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  InstalledProjectSummary,
  InstalledAppDetail,
  InstalledAppId,
  InstalledAppPackageId,
  InstalledAppPreviewResult,
  InstalledAppSnapshotId,
  InstalledAppVersion,
} from "@t3tools/contracts/bottega";
import { useNavigate } from "@tanstack/react-router";
import { T, Var, useGT } from "gt-react";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  DatabaseIcon,
  ExternalLinkIcon,
  GlobeIcon,
  PackageIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import { AppIcon } from "./AppIcon";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { DirectoryLayout } from "../directory/AppDirectory";
import { resolveEmbedOrigin } from "./appNavigation";
import { InstalledProjectManager } from "./InstalledProjectManager";
import {
  installedAppsChangeProject,
  installedAppsInstall,
  installedAppsPreviewInstall,
  runAppCommand,
} from "./appRpc";
import { useAppReleaseError } from "./useAppReleaseError";

export interface InstalledAppInstallBackend {
  readonly installProject?: (
    input: Extract<
      import("@t3tools/contracts/bottega").InstalledProjectChange,
      { action: "install" }
    >,
  ) => Promise<InstalledProjectSummary | undefined>;
  readonly previewInstall: (input: {
    readonly environmentId: EnvironmentId;
    readonly packageId: InstalledAppPackageId;
    readonly version?: InstalledAppVersion | undefined;
  }) => Promise<InstalledAppPreviewResult>;
  readonly install: (input: {
    readonly environmentId: EnvironmentId;
    readonly packageId: InstalledAppPackageId;
    readonly version?: InstalledAppVersion | undefined;
    readonly expectedSha256: InstalledAppPreviewResult["sha256"];
    readonly expectNotInstalled?: boolean | undefined;
    readonly expectedInstallationId?: InstalledAppId | undefined;
    readonly expectedSnapshotId?: InstalledAppSnapshotId | undefined;
    readonly expectedDataId?: AppDataId | undefined;
    readonly dataId?: AppDataId | undefined;
    readonly createNewData?: boolean | undefined;
  }) => Promise<InstalledAppDetail>;
  readonly onOpenInstalled: (installationId: InstalledAppId, environmentId: EnvironmentId) => void;
  readonly onCancel: () => void;
}

interface PreviewLoadState {
  readonly key: string;
  readonly preview: InstalledAppPreviewResult | null;
  readonly error: string | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function InstalledAppInstallPage({
  packageId,
  version,
  environmentId,
  backend,
  isDesktop = isElectron,
}: {
  readonly packageId: InstalledAppPackageId;
  readonly version?: InstalledAppVersion | undefined;
  readonly environmentId?: EnvironmentId | undefined;
  readonly backend?: InstalledAppInstallBackend | undefined;
  readonly isDesktop?: boolean | undefined;
}) {
  const gt = useGT();
  const errorMessage = useAppReleaseError();
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const resolvedEnvironmentId = environmentId ?? primaryEnvironmentId;

  const [refreshNonce, setRefreshNonce] = useState(0);
  const [loadState, setLoadState] = useState<PreviewLoadState | null>(null);
  const [selectedDataChoice, setSelectedDataChoice] = useState<{
    readonly key: string;
    readonly value: "new" | AppDataId;
  } | null>(null);
  const [managed, setManaged] = useState<{ key: string; app: InstalledProjectSummary }>();
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  const requestKey = `${resolvedEnvironmentId ?? "none"}:${packageId}:${version ?? "latest"}:${refreshNonce}`;

  const defaultBackend: InstalledAppInstallBackend = {
    installProject: async (input) =>
      resolvedEnvironmentId
        ? (
            await runAppCommand(registry, installedAppsChangeProject, {
              environmentId: resolvedEnvironmentId,
              input,
            })
          ).installation
        : undefined,
    previewInstall: ({ environmentId: envId, packageId: pkg, version: ver }) =>
      runAppCommand(registry, installedAppsPreviewInstall, {
        environmentId: envId,
        input: { packageId: pkg, ...(ver ? { version: ver } : {}) },
      }),
    install: ({
      environmentId: envId,
      packageId: pkg,
      version: ver,
      expectedSha256,
      expectNotInstalled,
      expectedInstallationId,
      expectedSnapshotId,
      expectedDataId,
      dataId,
      createNewData,
    }) => {
      const embedOrigin = resolveEmbedOrigin();
      return runAppCommand(registry, installedAppsInstall, {
        environmentId: envId,
        input: {
          packageId: pkg,
          ...(ver ? { version: ver } : {}),
          expectedSha256,
          ...(expectNotInstalled ? { expectNotInstalled: true } : {}),
          ...(expectedInstallationId ? { expectedInstallationId } : {}),
          ...(expectedSnapshotId ? { expectedSnapshotId } : {}),
          ...(expectedDataId ? { expectedDataId } : {}),
          ...(dataId ? { dataId } : {}),
          ...(createNewData !== undefined ? { createNewData } : {}),
          ...(embedOrigin === undefined ? {} : { embedOrigin }),
        },
      });
    },
    onOpenInstalled: (installationId, envId) => {
      void navigate({
        to: "/apps/installed/$installationId",
        params: { installationId },
        search: envId !== primaryEnvironmentId ? { environmentId: envId } : {},
      });
    },
    onCancel: () => {
      void navigate({ to: "/apps" });
    },
  };

  const api = backend ?? defaultBackend;

  const loadPreview = useEffectEvent((envId: EnvironmentId) =>
    api.previewInstall({ environmentId: envId, packageId, version }).then(
      (preview) => ({ ok: true as const, preview }),
      (cause) => ({
        ok: false as const,
        error: errorMessage(cause, gt`Could not load this App release.`),
      }),
    ),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetches allowlisted GitHub release metadata on user navigation or explicit retry.
  useEffect(() => {
    if (!resolvedEnvironmentId) return;
    let cancelled = false;
    void loadPreview(resolvedEnvironmentId).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setLoadState({ key: requestKey, preview: result.preview, error: null });
      } else {
        setLoadState({ key: requestKey, preview: null, error: result.error });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedEnvironmentId, requestKey]);

  const loading = Boolean(resolvedEnvironmentId) && loadState?.key !== requestKey;
  const preview = loadState?.key === requestKey ? loadState.preview : null;
  const previewError = loadState?.key === requestKey ? loadState.error : null;
  const current = preview?.alreadyInstalled;
  const installedProject = preview?.projectInstall;
  const manageProject =
    installedProject &&
    (installedProject.isDowngrade || installedProject.version === preview?.version);
  const newer = current?.isDowngrade
    ? current
    : installedProject?.isDowngrade
      ? installedProject
      : undefined;
  const openCurrent = current?.isDowngrade || (current?.isSameVersion && !current.dataUnavailable);

  const needsDataSelection = Boolean(
    preview && !openCurrent && (!current || current.dataUnavailable),
  );
  const defaultDataChoice: "new" | AppDataId =
    needsDataSelection && preview && preview.existingDataCandidates.length > 0
      ? preview.existingDataCandidates[0]!.dataId
      : "new";
  const activeDataChoice =
    selectedDataChoice?.key === requestKey ? selectedDataChoice.value : defaultDataChoice;

  async function handleConfirmInstall() {
    if (!resolvedEnvironmentId || !preview || openCurrent || installing) return;
    setInstalling(true);
    setInstallError(null);
    try {
      if (preview.kind === "project") {
        const result = await api.installProject?.({
          action: "install",
          packageId: preview.packageId,
          version: manageProject ? installedProject.version : preview.version,
          expectedSha256: manageProject ? installedProject.sha256 : preview.sha256,
          ...(preview.projectInstall
            ? {
                previous: {
                  installationId: preview.projectInstall.installationId,
                  snapshotId: preview.projectInstall.snapshotId,
                },
              }
            : {}),
        });
        if (result) setManaged({ key: requestKey, app: result });
        setInstalling(false);
        return;
      }
      const detail = await api.install({
        environmentId: resolvedEnvironmentId,
        packageId: preview.packageId,
        version: preview.version,
        expectedSha256: preview.sha256,
        ...(preview.alreadyInstalled
          ? {
              expectedInstallationId: preview.alreadyInstalled.installationId,
              expectedSnapshotId: preview.alreadyInstalled.snapshotId,
              expectedDataId: preview.alreadyInstalled.dataId,
            }
          : { expectNotInstalled: true }),
        ...(needsDataSelection && activeDataChoice !== "new"
          ? { dataId: activeDataChoice, createNewData: false }
          : needsDataSelection
            ? { createNewData: true }
            : {}),
      });
      toastManager.add({
        type: "success",
        title: preview.alreadyInstalled
          ? preview.alreadyInstalled.dataUnavailable
            ? gt`Reconnected dataset for ${detail.name}`
            : gt`Updated ${detail.name} to v${detail.version}`
          : gt`Installed ${detail.name}`,
      });
      api.onOpenInstalled(detail.installationId, resolvedEnvironmentId);
    } catch (cause) {
      const message = errorMessage(cause, gt`Installation failed.`);
      setInstallError(message);
      // If checksum, installation state, or dataset binding changed during confirmation, refresh preview.
      if (
        cause &&
        typeof cause === "object" &&
        "code" in cause &&
        (cause.code === "checksum_mismatch" ||
          cause.code === "installation_changed" ||
          cause.code === "data_unavailable")
      ) {
        setRefreshNonce((n) => n + 1);
      }
    }
    setInstalling(false);
  }

  return (
    <DirectoryLayout
      detail
      appTitle={
        <span className="inline-flex items-center gap-1.5">
          <PackageIcon className="size-4 text-muted-foreground" />
          <T>Install App</T>
        </span>
      }
    >
      {!resolvedEnvironmentId ? (
        <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          <T>Connect to a Bottega computer before installing Apps.</T>
        </div>
      ) : managed?.key === requestKey ? (
        <div className="mx-auto max-w-md">
          <InstalledProjectManager
            key={managed.app.snapshotId}
            app={managed.app}
            environmentId={resolvedEnvironmentId}
            initiallyOpen={!managed.app.bindings.length}
            onChange={(app) => (app ? setManaged({ key: requestKey, app }) : api.onCancel())}
          />
        </div>
      ) : loading ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground"
        >
          <Spinner className="size-4" />
          <T>Loading App details…</T>
        </div>
      ) : previewError || !preview ? (
        <div
          role="alert"
          data-install-error=""
          className="space-y-4 rounded-xl border border-destructive/40 bg-card p-6"
        >
          <div className="flex items-start gap-3">
            <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="space-y-1">
              <h2 className="text-base font-medium">
                <T>Could not load this App</T>
              </h2>
              <p className="text-sm text-muted-foreground">
                {previewError ?? gt`Could not load this App release.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setRefreshNonce((n) => n + 1)}>
              <RefreshCwIcon className="size-4" />
              <T>Try again</T>
            </Button>
            <Button type="button" variant="ghost" onClick={() => api.onCancel()}>
              <T>Cancel</T>
            </Button>
          </div>
        </div>
      ) : (
        <div data-install-confirmation="" className="space-y-5">
          <div className="rounded-xl border border-border bg-card p-6">
            <div className="flex items-start gap-3 sm:gap-4">
              <AppIcon icon={preview.icon} size="detail" />
              <div className="min-w-0 flex-1 space-y-1 break-words">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{preview.displayName}</h2>
                  <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    v{preview.version}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {preview.packageId === "zhuanxie" ? (
                    <T>Write and review lessons in a project.</T>
                  ) : (
                    preview.description
                  )}
                </p>
              </div>
            </div>

            <dl className="mt-5 grid gap-3 border-t border-border/70 pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">
                  <T>Source repository</T>
                </dt>
                <dd className="mt-0.5 flex items-center gap-1.5 font-mono text-xs">
                  <span>{preview.repo}</span>
                  <a
                    href={preview.repoUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center text-muted-foreground hover:text-foreground"
                    aria-label={gt`Open repository on GitHub`}
                  >
                    <ExternalLinkIcon className="size-3.5" />
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  <T>Publisher</T>
                </dt>
                <dd className="mt-0.5 text-xs font-medium">{preview.publisher}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  <T>Release package</T>
                </dt>
                <dd className="mt-0.5 font-mono text-xs">
                  {preview.assetName} ({formatBytes(preview.assetSize)})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  <T>Minimum Bottega version</T>
                </dt>
                <dd className="mt-0.5 font-mono text-xs">
                  v{preview.minClientVersion}
                  {!preview.clientCompatible ? (
                    <span className="ml-2 text-destructive">
                      <T>(Update required)</T>
                    </span>
                  ) : null}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">
                  <T>SHA-256 checksum</T>
                </dt>
                <dd className="mt-0.5 break-all font-mono text-2xs text-muted-foreground">
                  {preview.sha256}
                </dd>
              </div>
            </dl>
          </div>

          {preview.kind === "project" ? (
            <div className="space-y-1 rounded-xl border border-border bg-card p-5">
              <p className="text-sm font-medium">
                <T>Desktop only</T>
              </p>
              <p className="text-xs text-muted-foreground">
                <T>After installation, choose a project and review access.</T>
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-5">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <GlobeIcon className="size-4 text-muted-foreground" />
                  <T>Site access</T>
                </div>
                {preview.browserOrigin ? (
                  <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                    <p>
                      <T>
                        Can open <Var>{preview.browserOrigin}</Var> inside Bottega Desktop.
                      </T>
                    </p>
                    {preview.observePaths.length > 0 ? (
                      <p>
                        <T>
                          Reading history observation is limited to{" "}
                          <Var>{preview.observePaths.join(", ")}</Var> and stays off until you allow
                          it when opening the App.
                        </T>
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    <T>This App does not request website access.</T>
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border bg-card p-5">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <DatabaseIcon className="size-4 text-muted-foreground" />
                  <T>Isolated data</T>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  <T>
                    Stores data in its own isolated Space dataset (<Var>{preview.datasetLabel}</Var>
                    ) with no project access, no terminal access, and no background AI calls.
                  </T>
                </p>
                {openCurrent ? null : current?.dataUnavailable ? (
                  <p
                    role="alert"
                    data-install-data-unavailable=""
                    className="mt-2 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
                  >
                    <T>
                      This App's previous dataset was deleted. Choose an existing dataset to
                      reconnect or create a new empty dataset before continuing.
                    </T>
                  </p>
                ) : current ? (
                  <p
                    data-install-preserves-dataset=""
                    className="mt-2 text-xs font-medium text-foreground"
                  >
                    <T>
                      Your existing dataset (<Var>{current.dataId}</Var>) will be kept across this
                      update.
                    </T>
                  </p>
                ) : null}
                {needsDataSelection &&
                (preview.existingDataCandidates.length > 0 ||
                  preview.alreadyInstalled?.dataUnavailable) ? (
                  <fieldset className="mt-3 space-y-2 border-t border-border/70 pt-3">
                    <legend className="text-xs font-medium text-foreground">
                      <T>Choose data storage</T>
                    </legend>
                    {preview.existingDataCandidates.map((candidate) => (
                      <label
                        key={candidate.dataId}
                        className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 p-2 text-xs"
                      >
                        <input
                          type="radio"
                          name="install-data-choice"
                          value={candidate.dataId}
                          checked={activeDataChoice === candidate.dataId}
                          onChange={() =>
                            setSelectedDataChoice({ key: requestKey, value: candidate.dataId })
                          }
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="block font-medium text-foreground">
                            <T>
                              Reconnect existing dataset: <Var>{candidate.name}</Var>
                            </T>
                          </span>
                          <span className="block text-muted-foreground">
                            {candidate.timeZone} · {candidate.dataId}
                          </span>
                        </span>
                      </label>
                    ))}
                    <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 p-2 text-xs">
                      <input
                        type="radio"
                        name="install-data-choice"
                        value="new"
                        checked={activeDataChoice === "new"}
                        onChange={() => setSelectedDataChoice({ key: requestKey, value: "new" })}
                        className="mt-0.5"
                      />
                      <span className="font-medium text-foreground">
                        <T>Create a new empty dataset</T>
                      </span>
                    </label>
                  </fieldset>
                ) : null}
              </div>
            </div>
          )}

          {!isDesktop && preview.kind !== "project" ? (
            <div
              role="note"
              className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground"
            >
              <T>
                Interactive browser viewing and recording run on Bottega Desktop. On web and mobile,
                opening this App shows your saved data in Bottega's built-in Space viewer without
                running external package scripts.
              </T>
            </div>
          ) : null}

          {preview.releaseNotes ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-medium">
                <T>Release notes</T>
              </h3>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {preview.releaseNotes}
              </pre>
            </div>
          ) : null}

          {installedProject?.version === preview.version &&
          installedProject.sha256 !== preview.sha256 ? (
            <p role="alert" className="text-sm text-destructive">
              <T>This release has a different checksum. Your installed copy will be kept.</T>
            </p>
          ) : null}
          {newer ? (
            <p role="status" className="flex items-center gap-2 text-sm">
              <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">
                v{newer.version}
              </span>
              <T>A newer version is already installed.</T>
            </p>
          ) : current?.observeScopeChanged ? (
            <div
              role="note"
              className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground"
            >
              <T>
                This update changes the App's declared browser observation scope. You will be asked
                to review and confirm recording permission the next time you open it.
              </T>
            </div>
          ) : null}

          {installError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive"
            >
              {installError}
            </div>
          ) : null}

          {/* Explicit confirmation footer: only Install/Open/Update + Cancel */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={installing}
              onClick={() => api.onCancel()}
            >
              <T>Cancel</T>
            </Button>

            {current && openCurrent ? (
              <Button
                type="button"
                data-install-open-existing=""
                onClick={() => api.onOpenInstalled(current.installationId, resolvedEnvironmentId)}
              >
                <CheckCircle2Icon className="size-4" />
                <T>Open</T>
              </Button>
            ) : (
              <Button
                type="button"
                data-install-confirm=""
                disabled={
                  installing ||
                  (!manageProject && !preview.clientCompatible) ||
                  (preview.kind === "project" && !isDesktop)
                }
                onClick={() => void handleConfirmInstall()}
              >
                {installing ? <Spinner className="size-4" /> : null}
                {preview.kind === "project" ? (
                  manageProject ? (
                    <T>Manage projects</T>
                  ) : preview.projectInstall ? (
                    <T>Update</T>
                  ) : (
                    <T>Install</T>
                  )
                ) : preview.alreadyInstalled?.dataUnavailable ? (
                  <T>Reconnect dataset</T>
                ) : preview.alreadyInstalled ? (
                  <T>Update</T>
                ) : (
                  <T>Install and open</T>
                )}
              </Button>
            )}
          </div>
        </div>
      )}
    </DirectoryLayout>
  );
}
