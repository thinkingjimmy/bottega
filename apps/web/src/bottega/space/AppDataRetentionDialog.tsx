/**
 * [INPUT]: Isolated App dataset identity, active retention policy, and preview/apply RPC commands.
 * [OUTPUT]: Retention policy dialog with live server preview counts, concurrency-safe apply, and automatic refresh on conflict or calendar day change.
 * [POS]: Opened from SpaceAppDataPage to adjust keepDays / maxRows and apply atomic retention cleanup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AppDataId,
  ProjectDbApplyRetentionResult,
  ProjectDbPreviewRetentionResult,
  ProjectDbRetentionPolicy,
} from "@t3tools/contracts/bottega";
import { T, part, plural, useGT, useLocale } from "gt-react";
import { useContext, useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import {
  appDataApplyRetentionPolicy,
  appDataPreviewRetentionPolicy,
  runAppCommand,
} from "../apps/appRpc";
import { formatAppDataTimestamp, parsePositiveIntInput } from "./appDataFormatting.logic";

export interface AppDataRetentionCommands {
  readonly previewRetentionPolicy: (
    environmentId: EnvironmentId,
    input: { readonly dataId: AppDataId; readonly policy: ProjectDbRetentionPolicy },
  ) => Promise<ProjectDbPreviewRetentionResult>;
  readonly applyRetentionPolicy: (
    environmentId: EnvironmentId,
    input: {
      readonly dataId: AppDataId;
      readonly policy: ProjectDbRetentionPolicy;
      readonly expectedDataVersion: number;
      readonly expectedDayKey: string;
      readonly source: "user";
    },
  ) => Promise<ProjectDbApplyRetentionResult>;
}

interface PreviewState {
  readonly key: string;
  readonly result: ProjectDbPreviewRetentionResult | null;
  readonly error: string | null;
}

export function AppDataRetentionDialog({
  environmentId,
  dataId,
  policy,
  commands,
  onClose,
  onApplied,
}: {
  readonly environmentId: EnvironmentId;
  readonly dataId: AppDataId;
  readonly policy: ProjectDbRetentionPolicy;
  readonly commands?: AppDataRetentionCommands | undefined;
  readonly onClose: () => void;
  readonly onApplied: (result: ProjectDbApplyRetentionResult) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const registry = useContext(RegistryContext);
  const [keepDaysText, setKeepDaysText] = useState(
    policy.keepDays === null ? "" : String(policy.keepDays),
  );
  const [maxRowsText, setMaxRowsText] = useState(
    policy.maxRows === null ? "" : String(policy.maxRows),
  );
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [previewSeq, setPreviewSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  const parsedKeepDays = parsePositiveIntInput(keepDaysText);
  const parsedMaxRows = parsePositiveIntInput(maxRowsText);
  const inputsValid = parsedKeepDays.ok && parsedMaxRows.ok;
  const keepDaysValue = parsedKeepDays.value;
  const maxRowsValue = parsedMaxRows.value;

  const candidatePolicy: ProjectDbRetentionPolicy | null = inputsValid
    ? {
        ...policy,
        keepDays: keepDaysValue,
        maxRows: maxRowsValue,
      }
    : null;
  const previewKey = candidatePolicy
    ? JSON.stringify([environmentId, dataId, keepDaysValue, maxRowsValue, previewSeq])
    : null;
  const previewPending = previewKey !== null && previewState?.key !== previewKey;
  const preview =
    previewKey !== null && previewState?.key === previewKey ? previewState.result : null;
  const previewError =
    previewKey !== null && previewState?.key === previewKey ? previewState.error : null;
  const fallbackPreviewError = gt`Could not preview retention changes.`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch fresh server-side retention preview whenever the candidate policy changes or a conflict forces a re-preview.
  useEffect(() => {
    if (!previewKey || !inputsValid) return;
    let cancelled = false;
    const targetPolicy: ProjectDbRetentionPolicy = {
      ...policy,
      keepDays: keepDaysValue,
      maxRows: maxRowsValue,
    };
    const pending = commands
      ? commands.previewRetentionPolicy(environmentId, { dataId, policy: targetPolicy })
      : runAppCommand(registry, appDataPreviewRetentionPolicy, {
          environmentId,
          input: { dataId, policy: targetPolicy },
        });
    void pending.then(
      (result) => {
        if (cancelled) return;
        setPreviewState({ key: previewKey, result, error: null });
      },
      (cause) => {
        if (cancelled) return;
        setPreviewState({
          key: previewKey,
          result: null,
          error:
            cause instanceof Error && cause.message.trim() ? cause.message : fallbackPreviewError,
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    commands,
    dataId,
    environmentId,
    fallbackPreviewError,
    inputsValid,
    keepDaysValue,
    maxRowsValue,
    policy,
    previewKey,
    registry,
  ]);

  async function handleApply(event: React.FormEvent) {
    event.preventDefault();
    if (!candidatePolicy || !preview || submitting || previewPending) return;
    setSubmitting(true);
    setNotice(null);
    setApplyError(null);
    try {
      const payload = {
        dataId,
        policy: candidatePolicy,
        expectedDataVersion: preview.dataVersion,
        expectedDayKey: preview.dayKey,
        source: "user" as const,
      };
      const result = commands
        ? await commands.applyRetentionPolicy(environmentId, payload)
        : await runAppCommand(registry, appDataApplyRetentionPolicy, {
            environmentId,
            input: payload,
          });
      if (result.status === "conflict") {
        setSubmitting(false);
        setNotice(
          gt`Data changed while you were previewing. Review the updated counts before applying.`,
        );
        setPreviewSeq((seq) => seq + 1);
        return;
      }
      if (result.status === "day_changed") {
        setSubmitting(false);
        setNotice(
          gt`The calendar day changed in ${{ timeZone: policy.timeZone }}. Review the updated counts before applying.`,
        );
        setPreviewSeq((seq) => seq + 1);
        return;
      }
      toastManager.add({
        type: "info",
        title:
          result.rowsDeleted > 0
            ? gt`${plural(
                { count: result.rowsDeleted },
                {
                  one: part`Updated retention policy and deleted ${{ count: result.rowsDeleted }} row.`,
                  other: part`Updated retention policy and deleted ${{ count: result.rowsDeleted }} rows.`,
                },
              )}`
            : gt`Updated retention policy.`,
      });
      onApplied(result);
      onClose();
    } catch (cause) {
      setSubmitting(false);
      setApplyError(
        cause instanceof Error && cause.message.trim()
          ? cause.message
          : gt`Could not apply retention policy.`,
      );
    }
  }

  const displayedError = applyError ?? previewError;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void handleApply(event)}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Retention policy</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="app-data-keep-days">
                    <T>Keep days</T>
                  </Label>
                  <Input
                    id="app-data-keep-days"
                    inputMode="numeric"
                    placeholder={gt`No limit`}
                    value={keepDaysText}
                    onChange={(event) => {
                      setKeepDaysText(event.target.value);
                      setNotice(null);
                    }}
                    disabled={submitting}
                  />
                  {!parsedKeepDays.ok ? (
                    <p className="text-xs text-destructive-foreground">
                      <T>Enter a positive whole number or leave empty.</T>
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="app-data-max-rows">
                    <T>Maximum rows</T>
                  </Label>
                  <Input
                    id="app-data-max-rows"
                    inputMode="numeric"
                    placeholder={gt`No limit`}
                    value={maxRowsText}
                    onChange={(event) => {
                      setMaxRowsText(event.target.value);
                      setNotice(null);
                    }}
                    disabled={submitting}
                  />
                  {!parsedMaxRows.ok ? (
                    <p className="text-xs text-destructive-foreground">
                      <T>Enter a positive whole number or leave empty.</T>
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2.5 text-xs">
                {previewPending ? (
                  <p role="status" className="flex items-center gap-2 text-muted-foreground">
                    <Spinner size="sm" />
                    <T>Calculating impact…</T>
                  </p>
                ) : preview ? (
                  <>
                    <p className="font-medium text-foreground tabular-nums">
                      {preview.rowsToDelete === 0 && preview.eventRowsToDelete === 0 ? (
                        <T>No existing rows will be deleted.</T>
                      ) : preview.eventRowsToDelete > 0 ? (
                        gt`Will delete ${{ rows: preview.rowsToDelete }} rows and ${{ events: preview.eventRowsToDelete }} events.`
                      ) : (
                        gt`${plural(
                          { count: preview.rowsToDelete },
                          {
                            one: part`Will delete ${{ count: preview.rowsToDelete }} row.`,
                            other: part`Will delete ${{ count: preview.rowsToDelete }} rows.`,
                          },
                        )}`
                      )}
                    </p>
                    <p className="text-muted-foreground">
                      {preview.cutoffUtc
                        ? gt`Cutoff: ${{ cutoff: formatAppDataTimestamp(preview.cutoffUtc, policy.timeZone, locale) }} (${{ timeZone: policy.timeZone }})`
                        : gt`Time zone: ${{ timeZone: policy.timeZone }}`}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    <T>Adjust the limits to preview cleanup impact.</T>
                  </p>
                )}
              </div>

              {notice ? (
                <p
                  role="status"
                  className="rounded-lg bg-warning-surface px-3 py-2 text-xs text-warning-foreground"
                >
                  {notice}
                </p>
              ) : null}

              {displayedError ? (
                <p role="alert" className="text-xs text-destructive-foreground">
                  {displayedError}
                </p>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <T>Cancel</T>
            </Button>
            <Button
              type="submit"
              disabled={!inputsValid || !preview || previewPending || submitting}
            >
              {submitting ? <Spinner size="sm" /> : null}
              <T>Apply policy</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
