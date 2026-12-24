/**
 * [INPUT]: Connected environments in scope, host AVD inspection RPC, server filesystem browse RPC, and settings write callback.
 * [OUTPUT]: useLocalAndroidAvdDirectorySetting hook (per-environment row props + single-machine dialog state) and BottegaAndroidAvdDirectoryDialog modal for Settings → Devices.
 * [POS]: Owns the Bottega local Android AVD directory UI and per-machine state wiring opened from Local simulators rows.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
} from "@t3tools/client-runtime/state/filesystem";
import {
  ensureBrowseDirectoryPath,
  getBrowseParentPath,
} from "@t3tools/client-runtime/state/projects";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AndroidAvdDirectoryChoice,
  DeviceInspectAndroidAvdDirectoryResult,
} from "@t3tools/contracts/bottega";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import { resolvePastedPath } from "@t3tools/shared/path";
import * as Cause from "effect/Cause";
import { type M, T, Var, part, plural, useGT, useMessages } from "gt-react";
import { CheckIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { getEnvironmentBrowsePlatform } from "~/components/CommandPalette.logic";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { deviceEnvironment } from "~/state/device";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import type { SourceRow } from "../settings/DeviceSourcesTable";
import {
  canSaveAndroidAvdDirectory,
  normalizeCustomAndroidAvdPath,
  resolveAndroidAvdSaveValue,
  resolveInitialAndroidAvdBrowsePath,
  resolveInitialAndroidAvdSelection,
  type AndroidAvdDirectoryOptionId,
} from "./androidAvdDirectory.logic";

const INSPECT_DEBOUNCE_MS = 220;
const BROWSE_SUGGESTION_LIMIT = 100;

interface ScopedEnvironmentLike {
  readonly environmentId: EnvironmentId;
  readonly serverConfig?:
    | {
        readonly environment: {
          readonly platform?: { readonly os?: string };
          readonly capabilities: { readonly localAndroidAvdDirectory?: boolean };
        };
        readonly settings: { readonly localAndroidAvdDirectory: string };
      }
    | null
    | undefined;
}

export function useLocalAndroidAvdDirectorySetting(params: {
  readonly connectedEnvironments: ReadonlyArray<ScopedEnvironmentLike>;
  readonly disabled: boolean;
  readonly write: (
    patches: ReadonlyArray<{ environmentId: EnvironmentId; patch: ServerSettingsPatch }>,
    failedTitle: string,
  ) => Promise<boolean>;
}) {
  const gt = useGT();
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<EnvironmentId | null>(null);

  // Target strictly one connected machine per dialog open so a path from one OS/machine is never written to another.
  const activeEnvironment =
    activeEnvironmentId !== null
      ? (params.connectedEnvironments.find(
          (environment) => environment.environmentId === activeEnvironmentId,
        ) ?? null)
      : null;
  const activeSupported =
    activeEnvironment?.serverConfig?.environment.capabilities.localAndroidAvdDirectory === true;
  const activeSavedValue = activeSupported
    ? (activeEnvironment.serverConfig?.settings.localAndroidAvdDirectory.trim() ?? "")
    : "";

  // Clear the dialog target if the machine disconnects or leaves scope so returning later never reopens it.
  if (activeEnvironmentId !== null && (!activeEnvironment || !activeSupported)) {
    setActiveEnvironmentId(null);
  }

  const rowPropsFor = (
    environment: ScopedEnvironmentLike | undefined,
    environmentLabel?: string,
  ): Pick<SourceRow, "detail" | "platformActions"> => {
    const supported =
      environment?.serverConfig?.environment.capabilities.localAndroidAvdDirectory === true;
    if (!supported) return {};
    const savedValue = environment.serverConfig?.settings.localAndroidAvdDirectory.trim() ?? "";
    const customized = savedValue.length > 0;
    return {
      ...(customized ? { detail: gt`Android AVD: ${{ path: savedValue }}` } : {}),
      platformActions: {
        android: {
          label: environmentLabel
            ? gt`Configure local Android emulator directory for ${{ environment: environmentLabel }}`
            : gt`Configure local Android emulator directory`,
          customized,
          disabled: params.disabled,
          onClick: () => setActiveEnvironmentId(environment.environmentId),
        },
      },
    };
  };

  const onSave = async (nextDirectory: string) => {
    if (!activeEnvironment) return;
    const targetEnvironmentId = activeEnvironment.environmentId;
    const saved = await params.write(
      [
        {
          environmentId: targetEnvironmentId,
          patch: { localAndroidAvdDirectory: nextDirectory },
        },
      ],
      gt`Android emulator directory not saved`,
    );
    if (saved) {
      setActiveEnvironmentId((current) => (current === targetEnvironmentId ? null : current));
    }
  };

  return {
    rowPropsFor,
    dialogProps: {
      open: activeSupported && activeEnvironment !== null,
      savedValue: activeSavedValue,
      environmentId: activeEnvironment?.environmentId ?? null,
      environmentOs: activeEnvironment?.serverConfig?.environment.platform?.os ?? null,
      onSave: (nextDirectory: string) => void onSave(nextDirectory),
      onClose: () => setActiveEnvironmentId(null),
    },
  };
}

export interface BottegaAndroidAvdDirectoryDialogProps {
  readonly open: boolean;
  readonly savedValue: string;
  readonly environmentId: EnvironmentId | null;
  readonly environmentOs?: string | null;
  readonly busy: boolean;
  readonly onSave: (nextDirectory: string) => void;
  readonly onClose: () => void;
}

export function BottegaAndroidAvdDirectoryDialog(props: BottegaAndroidAvdDirectoryDialogProps) {
  if (!props.open || props.environmentId === null) return null;
  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen && !props.busy) props.onClose();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!props.busy}>
        <BottegaAndroidAvdDirectoryForm
          key={`${props.environmentId}:${props.savedValue}`}
          savedValue={props.savedValue}
          environmentId={props.environmentId}
          environmentOs={props.environmentOs}
          busy={props.busy}
          onSave={props.onSave}
        />
      </DialogPopup>
    </Dialog>
  );
}

const commandFailureText = (cause: Cause.Cause<unknown>, fallback: string, m: M) => {
  const error = Cause.squash(cause);
  return error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : fallback;
};

function BottegaAndroidAvdDirectoryForm(props: {
  readonly savedValue: string;
  readonly environmentId: EnvironmentId;
  readonly environmentOs?: string | null | undefined;
  readonly busy: boolean;
  readonly onSave: (nextDirectory: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const readMessages = useEffectEvent(() => m);
  const inspectCommand = useAtomCommand(deviceEnvironment.inspectAndroidAvdDirectory, {
    reportFailure: false,
  });
  const filesystemAccess = useFilesystemReadAccess(props.environmentId);
  const checkingAccess = filesystemAccess.isPending;
  const canReadFilesystem = filesystemAccess.canReadFiles;
  const browsePlatform = getEnvironmentBrowsePlatform(props.environmentOs);

  const initial = resolveInitialAndroidAvdSelection(props.savedValue, null);
  const [selection, setSelection] = useState<AndroidAvdDirectoryOptionId>(initial.selection);
  const [customDraft, setCustomDraft] = useState(initial.customDraft);
  const [browsing, setBrowsing] = useState(false);
  const [inspection, setInspection] = useState<DeviceInspectAndroidAvdDirectoryResult | null>(null);
  const [choicesError, setChoicesError] = useState<string | null>(null);
  const [customInspection, setCustomInspection] = useState<
    DeviceInspectAndroidAvdDirectoryResult["inspected"] | undefined
  >(undefined);
  const [customInspectError, setCustomInspectError] = useState<string | null>(null);
  const [loadedChoices, setLoadedChoices] = useState(false);
  const [settledInspectPath, setSettledInspectPath] = useState<string | null>(null);
  const userEditedSelectionRef = useRef(false);
  const customInputRef = useRef<HTMLInputElement>(null);
  const immediateInspectPathRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadingChoices = checkingAccess || (canReadFilesystem && !loadedChoices);

  // Load host default & inherited environment AVD directory candidates when the dialog opens.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queries host AVD directory metadata over RPC once filesystem read access is ready
  useEffect(() => {
    if (checkingAccess || !canReadFilesystem) return;
    let cancelled = false;
    const normalizedSaved = normalizeCustomAndroidAvdPath(props.savedValue);
    void inspectCommand({
      environmentId: props.environmentId,
      input: normalizedSaved ? { path: normalizedSaved } : {},
    }).then((result) => {
      if (cancelled) return;
      setLoadedChoices(true);
      if (result._tag !== "Success") {
        setChoicesError(
          commandFailureText(
            result.cause,
            "Could not inspect Android AVD directories.",
            readMessages(),
          ),
        );
        return;
      }
      setChoicesError(null);
      const data = result.value;
      setInspection(data);
      if (data.inspected) {
        setCustomInspection(data.inspected);
        setCustomInspectError(null);
        setSettledInspectPath(data.inspected.inputPath);
      }
      if (!userEditedSelectionRef.current) {
        const resolved = resolveInitialAndroidAvdSelection(props.savedValue, data);
        setSelection(resolved.selection);
        setCustomDraft(resolved.customDraft);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canReadFilesystem, checkingAccess, inspectCommand, props.environmentId, props.savedValue]);

  const normalizedCustomDraft = normalizeCustomAndroidAvdPath(customDraft);
  const inspectingCustom =
    !checkingAccess &&
    canReadFilesystem &&
    selection === "custom" &&
    normalizedCustomDraft.length > 0 &&
    settledInspectPath !== normalizedCustomDraft;

  // Inspect a custom directory path after typing pauses (or immediately when browsing folders).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- manages a debounced timer to validate custom host paths over RPC
  useEffect(() => {
    if (!inspectingCustom) return;
    const seq = ++requestSeqRef.current;
    const delayMs =
      immediateInspectPathRef.current === normalizedCustomDraft ? 0 : INSPECT_DEBOUNCE_MS;
    if (delayMs === 0) {
      immediateInspectPathRef.current = null;
    }
    const timer = window.setTimeout(() => {
      void inspectCommand({
        environmentId: props.environmentId,
        input: { path: normalizedCustomDraft },
      }).then((result) => {
        if (seq !== requestSeqRef.current) return;
        setSettledInspectPath(normalizedCustomDraft);
        if (result._tag === "Success") {
          setCustomInspectError(null);
          setCustomInspection(result.value.inspected);
        } else {
          setCustomInspection(undefined);
          setCustomInspectError(
            commandFailureText(result.cause, "Could not inspect this directory.", readMessages()),
          );
        }
      });
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [inspectCommand, inspectingCustom, normalizedCustomDraft, props.environmentId]);

  const browsePath = getFilesystemBrowsePath(
    customDraft,
    browsePlatform,
    selection === "custom" && browsing && canReadFilesystem,
  );
  const showFolderBrowser = browsePath.isBrowsing && browsePath.directoryPath.length > 0;
  const browseQuery = useEnvironmentQuery(
    showFolderBrowser
      ? filesystemEnvironment.browse({
          environmentId: props.environmentId,
          input: { partialPath: browsePath.directoryPath },
        })
      : null,
  );
  const { visibleEntries } = filterFilesystemBrowseEntries(
    browseQuery.data?.entries ?? [],
    browsePath.filterQuery,
  );
  const parentPath = browsePath.canBrowseUp
    ? browsePath.parentPath
    : browseQuery.data
      ? getBrowseParentPath(ensureBrowseDirectoryPath(browseQuery.data.parentPath))
      : null;
  const hiddenCount = Math.max(0, visibleEntries.length - BROWSE_SUGGESTION_LIMIT);

  const choices: ReadonlyArray<AndroidAvdDirectoryChoice> =
    inspection && inspection.choices.length > 0
      ? inspection.choices
      : [
          {
            id: "default",
            path: "~/.android/avd",
            exists: true,
            avdCount: 0,
          },
        ];

  const showChoiceCounts = inspection !== null;
  const canSave = canSaveAndroidAvdDirectory({
    savedValue: props.savedValue,
    selection,
    customDraft,
    inspection,
    customInspection,
    customInspectError,
    canInspect: canReadFilesystem,
    inspectingCustom,
    busy: props.busy,
  });

  const handleToggleBrowse = () => {
    if (!canReadFilesystem) return;
    if (showFolderBrowser) {
      setBrowsing(false);
      setCustomDraft((current) => normalizeCustomAndroidAvdPath(current));
      return;
    }
    userEditedSelectionRef.current = true;
    setSelection("custom");
    const nextBrowsePath = resolveInitialAndroidAvdBrowsePath(
      customDraft,
      inspection,
      browsePlatform,
    );
    immediateInspectPathRef.current = normalizeCustomAndroidAvdPath(nextBrowsePath);
    setCustomDraft(nextBrowsePath);
    setBrowsing(true);
  };

  const navigateBrowseDirectory = (nextPath: string) => {
    userEditedSelectionRef.current = true;
    immediateInspectPathRef.current = normalizeCustomAndroidAvdPath(nextPath);
    setCustomDraft(nextPath);
  };

  const formatAvdCount = (count: number) =>
    gt`${plural(
      { count },
      {
        one: part`${{ count }} virtual device`,
        other: part`${{ count }} virtual devices`,
      },
    )}`;

  const renderCustomStatus = () => {
    if (normalizedCustomDraft.length === 0) {
      return (
        <p className="text-xs text-muted-foreground">
          <T>Enter or choose an absolute folder path.</T>
        </p>
      );
    }
    if (inspectingCustom) {
      return (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner size="xs" />
          <T>Checking directory…</T>
        </p>
      );
    }
    if (customInspectError !== null && settledInspectPath === normalizedCustomDraft) {
      return (
        <p role="alert" className="text-xs text-destructive">
          {customInspectError}
        </p>
      );
    }
    if (!canReadFilesystem) {
      return null;
    }
    if (!customInspection || customInspection.inputPath !== normalizedCustomDraft) {
      return null;
    }
    if (customInspection.error === "not_absolute") {
      return (
        <p role="alert" className="text-xs text-destructive">
          <T>Enter an absolute folder path on this machine.</T>
        </p>
      );
    }
    if (customInspection.error === "filesystem_root") {
      return (
        <p role="alert" className="text-xs text-destructive">
          <T>Cannot use a filesystem root as the AVD directory.</T>
        </p>
      );
    }
    if (customInspection.error === "not_a_directory") {
      return (
        <p role="alert" className="text-xs text-destructive">
          <T>This path points to a file, not a directory.</T>
        </p>
      );
    }
    if (customInspection.error === "permission_denied") {
      return (
        <p role="alert" className="text-xs text-destructive">
          <T>Bottega does not have permission to access this directory.</T>
        </p>
      );
    }
    if (!customInspection.exists) {
      return (
        <p className="text-xs text-warning">
          <T>Directory does not exist yet (0 virtual devices).</T>
        </p>
      );
    }
    if (customInspection.avdCount === 0) {
      return (
        <p className="text-xs text-muted-foreground">
          <T>Empty directory (0 virtual devices).</T>
        </p>
      );
    }
    return (
      <p className="flex items-center gap-1.5 text-xs text-success-foreground">
        <CheckIcon className="size-3.5 shrink-0" aria-hidden />
        <span>
          {gt`${plural(
            { count: customInspection.avdCount },
            {
              one: part`Found ${{ count: customInspection.avdCount }} virtual device`,
              other: part`Found ${{ count: customInspection.avdCount }} virtual devices`,
            },
          )}`}
        </span>
      </p>
    );
  };

  const folderRowClassName =
    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        const nextValue = resolveAndroidAvdSaveValue(selection, customDraft, inspection);
        props.onSave(nextValue);
      }}
    >
      <DialogHeader>
        <DialogTitle>{gt`Android emulator directory`}</DialogTitle>
        <DialogDescription>
          {gt`Choose the folder where local Android virtual devices (AVDs) are stored. Used for discovery, live streaming, and agent-device.`}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-3 px-6 pb-3">
        {choicesError !== null ? (
          <p role="alert" className="text-xs text-destructive">
            {choicesError}
          </p>
        ) : !checkingAccess && !canReadFilesystem ? (
          <p className="text-xs text-muted-foreground">
            <T>
              This connection needs filesystem read access to choose a custom Android emulator
              directory.
            </T>
          </p>
        ) : null}

        {loadingChoices ? (
          <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-card/40 px-3.5 py-4 text-xs text-muted-foreground">
            <Spinner size="xs" />
            <T>Checking Android AVD directories…</T>
          </div>
        ) : (
          <div
            role="radiogroup"
            aria-label={gt`Android emulator directory`}
            className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/70 bg-card/40"
          >
            {choices.map((choice) => {
              const selected = selection === choice.id;
              return (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={props.busy}
                  onClick={() => {
                    userEditedSelectionRef.current = true;
                    setSelection(choice.id);
                    setBrowsing(false);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                    selected ? "bg-muted/45" : "hover:bg-muted/30",
                  )}
                >
                  <RadioIndicator selected={selected} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {choice.id === "env" ? (
                          <T>
                            Environment (
                            <code className="font-mono text-xs">
                              <Var>{choice.envVar ?? "ANDROID_AVD_HOME"}</Var>
                            </code>
                            )
                          </T>
                        ) : (
                          <T>System default</T>
                        )}
                      </span>
                      {showChoiceCounts ? (
                        <span
                          className={cn(
                            "shrink-0 text-xs tabular-nums",
                            choice.error === "permission_denied"
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {choice.error === "permission_denied"
                            ? gt({ context: "directory status" })`Permission denied`
                            : choice.exists
                              ? formatAvdCount(choice.avdCount)
                              : gt({ context: "directory status" })`Not created`}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {choice.path}
                    </p>
                  </div>
                </button>
              );
            })}

            <div className={cn("flex flex-col", selection === "custom" && "bg-muted/45")}>
              <button
                type="button"
                role="radio"
                aria-checked={selection === "custom"}
                disabled={props.busy || !canReadFilesystem}
                onClick={() => {
                  userEditedSelectionRef.current = true;
                  setSelection("custom");
                  window.setTimeout(() => customInputRef.current?.focus(), 0);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                  selection !== "custom" && "hover:bg-muted/30",
                )}
              >
                <RadioIndicator selected={selection === "custom"} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-sm font-medium text-foreground">
                    <T>Custom directory</T>
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    <T>Enter or choose another local folder for Android AVDs.</T>
                  </span>
                </div>
              </button>

              {selection === "custom" ? (
                <div className="space-y-2 ps-10 pe-3.5 pb-3.5">
                  <div className="flex items-center gap-2">
                    <Input
                      ref={customInputRef}
                      aria-label={gt`Custom Android AVD directory`}
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={props.busy || !canReadFilesystem}
                      size="compact"
                      font="mono"
                      value={customDraft}
                      placeholder={gt`/path/to/avds or ~/android-avds`}
                      className="min-w-0 flex-1"
                      onChange={(event) => {
                        userEditedSelectionRef.current = true;
                        const next = resolvePastedPath(customDraft, event.target.value);
                        setCustomDraft(next);
                      }}
                    />
                    {canReadFilesystem ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={showFolderBrowser ? "secondary" : "outline"}
                        aria-expanded={showFolderBrowser}
                        disabled={props.busy}
                        onClick={handleToggleBrowse}
                      >
                        <FolderOpenIcon className="size-3.5" aria-hidden />
                        {gt({ context: "button, toggles the inline folder browser" })`Browse`}
                      </Button>
                    ) : null}
                  </div>
                  {renderCustomStatus()}
                  {showFolderBrowser ? (
                    <div
                      role="region"
                      aria-label={gt`Folders on this machine`}
                      className="max-h-44 overflow-y-auto rounded-lg border border-border/70 bg-background/70 p-1"
                    >
                      {parentPath !== null ? (
                        <button
                          type="button"
                          disabled={props.busy}
                          className={folderRowClassName}
                          onClick={() => navigateBrowseDirectory(parentPath)}
                        >
                          <FolderIcon
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                          <span className="font-mono">..</span>
                        </button>
                      ) : null}
                      {visibleEntries.slice(0, BROWSE_SUGGESTION_LIMIT).map((entry) => (
                        <button
                          key={entry.fullPath}
                          type="button"
                          disabled={props.busy}
                          className={folderRowClassName}
                          onClick={() =>
                            navigateBrowseDirectory(ensureBrowseDirectoryPath(entry.fullPath))
                          }
                        >
                          <FolderIcon
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                          <span className="min-w-0 truncate">{entry.name}</span>
                        </button>
                      ))}
                      {browseQuery.error ? (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          {browseQuery.error}
                        </p>
                      ) : browseQuery.isPending && browseQuery.data === null ? (
                        <p
                          role="status"
                          className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-muted-foreground"
                        >
                          <Spinner size="xs" />
                          <T>Loading folders…</T>
                        </p>
                      ) : visibleEntries.length === 0 ? (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          <T>No matching subfolders.</T>
                        </p>
                      ) : hiddenCount > 0 ? (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          <T>
                            <Var>{hiddenCount}</Var> more. Keep typing to narrow the list.
                          </T>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        )}

        <p className="text-xs leading-relaxed text-muted-foreground">
          <T>
            Saving restarts the local device hub and agent-device, then rescans devices in the
            selected directory.
          </T>
        </p>
      </div>

      <DialogFooter>
        <Button type="submit" size="md" disabled={!canSave}>
          {props.busy ? <Spinner size="xs" /> : null}
          {props.busy ? gt`Saving…` : gt({ context: "verb, saves dialog changes" })`Save`}
        </Button>
      </DialogFooter>
    </form>
  );
}

function RadioIndicator({ selected }: { readonly selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
        selected ? "border-foreground bg-foreground" : "border-border bg-transparent",
      )}
    >
      {selected ? <span className="size-1.5 rounded-full bg-background" /> : null}
    </span>
  );
}
