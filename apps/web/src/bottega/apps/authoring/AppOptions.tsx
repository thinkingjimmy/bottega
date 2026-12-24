/**
 * [INPUT]: The installed App, scoped environment, version history, and AI metadata.
 * [OUTPUT]: App version restoration and App AI settings dialogs.
 * [POS]: Opens from the App menu across page, panel and window.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppSummary, AppVersion } from "@t3tools/contracts/bottega";
import { Link } from "@tanstack/react-router";
import { T, useGT, useLocale, Var } from "gt-react";
import { useContext, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { useThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { threadFamilies } from "~/state/threads";
import {
  appAiLog,
  appAiSettings,
  appDetail,
  appVersions,
  restoreApp,
  runAppCommand,
  saveAppAiSettings,
} from "../appRpc";
import { AppAiModelChoice } from "./AppAiModelChoice";

export type AppOption = "versions" | "settings";

export function AppOptions({
  app,
  environmentId,
  option,
  close,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
  option: AppOption | null;
  close: () => void;
}) {
  return (
    <Dialog
      open={option !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup>
        {option === "versions" ? <Versions app={app} environmentId={environmentId} /> : null}
        {option === "settings" ? <AiSettings app={app} environmentId={environmentId} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function Versions({ app, environmentId }: { app: AppSummary; environmentId: EnvironmentId }) {
  const registry = useContext(RegistryContext);
  const gt = useGT();
  const locale = useLocale();
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const ref = { projectId: app.projectId, appId: app.appId };
  const versions = useEnvironmentQuery(appVersions({ environmentId, input: ref }));
  const canRestore = useAtomValue(restoreApp.permissionAtom(environmentId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function restore(snapshotId: string) {
    if (busy || !window.confirm(gt`Restore this version? It will replace the app's current draft.`))
      return;
    setError(false);
    setBusy(true);
    try {
      await runAppCommand(registry, restoreApp, { environmentId, input: { ...ref, snapshotId } });
      versions.refresh();
    } catch {
      setError(true);
    }
    setBusy(false);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Versions</T>
        </DialogTitle>
        <DialogDescription>
          <T>Restore the app and its draft to a published version.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        {versions.error || error ? (
          <p role="alert" className="text-sm text-destructive">
            <T>Could not access app versions.</T>
          </p>
        ) : null}
        {!versions.data && !versions.error ? (
          <p role="status" className="text-sm">
            <T>Loading versions…</T>
          </p>
        ) : null}
        <ul className="divide-y divide-border">
          {versions.data?.map((entry) => (
            <AppVersionRow
              key={entry.snapshotId}
              entry={entry}
              environmentId={environmentId}
              format={format}
              canRestore={canRestore}
              busy={busy}
              onRestore={restore}
            />
          ))}
        </ul>
      </DialogPanel>
    </>
  );
}

function AppVersionRow({
  entry,
  environmentId,
  format,
  canRestore,
  busy,
  onRestore,
}: {
  readonly entry: AppVersion;
  readonly environmentId: EnvironmentId;
  readonly format: Intl.DateTimeFormat;
  readonly canRestore: boolean;
  readonly busy: boolean;
  readonly onRestore: (snapshotId: string) => Promise<void>;
}) {
  const { version, snapshotId, publishedAt, sourceThreadId, current } = entry;
  const sourceThreadRef = sourceThreadId ? scopeThreadRef(environmentId, sourceThreadId) : null;
  const sourceThread = useThreadShell(sourceThreadRef);
  // The shell index omits older settled conversations; verify via thread-family lookup before hiding.
  const sourceFamily = useEnvironmentQuery(
    sourceThreadRef !== null && sourceThread === null
      ? threadFamilies.familyAtom(environmentId, sourceThreadRef.threadId)
      : null,
  );
  const resolvedSourceThread =
    sourceThread ?? sourceFamily.data?.threads.find((row) => row.id === sourceThreadId) ?? null;
  const showSourceThreadLink =
    sourceThreadId !== null &&
    resolvedSourceThread !== null &&
    resolvedSourceThread.deletedAt === null;

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="grid min-w-0 gap-1 text-sm">
        <span className="font-medium">
          <T>
            Version <Var>{version}</Var>
          </T>
        </span>
        <time dateTime={publishedAt} className="text-muted-foreground">
          {format.format(new Date(publishedAt))}
        </time>
        {showSourceThreadLink ? (
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId, threadId: sourceThreadId }}
            className="text-xs text-muted-foreground underline"
          >
            <T>Publishing conversation</T>
          </Link>
        ) : null}
      </div>
      {current ? (
        <span className="text-xs text-muted-foreground">
          <T>Current</T>
        </span>
      ) : (
        <Button
          size="xs"
          variant="outline"
          disabled={!canRestore || busy}
          onClick={() => void onRestore(snapshotId)}
        >
          <T>Restore</T>
        </Button>
      )}
    </li>
  );
}

function AiSettings({ app, environmentId }: { app: AppSummary; environmentId: EnvironmentId }) {
  const gt = useGT();
  const locale = useLocale();
  const registry = useContext(RegistryContext);
  const ref = { projectId: app.projectId, appId: app.appId };
  const target = { environmentId, input: ref };
  const detail = useEnvironmentQuery(appDetail(target));
  const settings = useEnvironmentQuery(appAiSettings(target));
  const log = useEnvironmentQuery(appAiLog(target));
  const canSave = useAtomValue(saveAppAiSettings.permissionAtom(environmentId));
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const functions = detail.data?.manifest.ai?.functions ?? [];

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>App settings</T>
        </DialogTitle>
        <DialogDescription>{app.name}</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="space-y-5">
          {error || settings.error || log.error ? (
            <p role="alert" className="text-sm text-destructive">
              <T>Could not access app AI settings.</T>
            </p>
          ) : null}
          <AppAiModelChoice
            environmentId={environmentId}
            selection={settings.data?.aiModelSelection ?? null}
            label={gt`Agent for AI calls`}
            follow={gt`Use global setting`}
            disabled={!canSave || !settings.data || saving}
            update={async (aiModelSelection) => {
              setSaving(true);
              setError(false);
              try {
                await runAppCommand(registry, saveAppAiSettings, {
                  environmentId,
                  input: { ...ref, settings: { aiModelSelection } },
                });
                settings.refresh();
              } catch {
                setError(true);
              }
              setSaving(false);
            }}
          />
          <section className="space-y-2">
            <h3 className="text-sm font-medium">
              <T>Declared functions</T>
            </h3>
            {functions.length ? (
              <ul className="space-y-2">
                {functions.map(({ name, description }) => (
                  <li key={name} className="text-sm">
                    <code>{name}</code>
                    <p className="text-xs text-muted-foreground">{description}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                <T>This app has no AI functions.</T>
              </p>
            )}
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-medium">
              <T>AI call history</T>
            </h3>
            {!log.data?.length ? (
              <p className="text-sm text-muted-foreground">
                <T>No calls yet.</T>
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {log.data.map((entry) => (
                  <li key={entry.id} className="grid gap-1 py-2 text-sm">
                    <span>
                      {entry.name} · {entry.model}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {entry.status === "completed" ? <T>Completed</T> : <T>Failed</T>} ·{" "}
                      {time.format(new Date(entry.at))} ·{" "}
                      {(entry.durationMs / 1000).toLocaleString(locale)}s
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogPanel>
    </>
  );
}
