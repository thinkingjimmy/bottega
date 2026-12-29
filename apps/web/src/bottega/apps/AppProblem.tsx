/**
 * [INPUT]: An App reference, its error history and permissions, the App edit flow, and the clipboard.
 * [OUTPUT]: AppProblemIndicator, AppPanelTabProblem, appReloadKey, and useAppReloadRequest.
 * [POS]: The only place an App problem shows. The panel tab and the page and window headers carry a warning mark; the mark opens the latest problem with one action.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppErrorReport, AppRef, AppSummary } from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useGT, useLocale } from "gt-react";
import { Check, Copy, RotateCw, TriangleAlert, Wrench } from "lucide-react";
import { useContext, useEffect, useEffectEvent, useState } from "react";
import { Button } from "../../components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../../components/ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useEnvironmentQuery } from "../../state/query";
import { parseInstalledProjectKey } from "./routes/installedProject";
import { useAppDetail } from "./appNavigation";
import { appErrors, clearAppErrors, runAppCommand } from "./appRpc";
import { useEditApp } from "./authoring/useEditApp";
import { appPanelRouteKey } from "./routes/appPanelRoutes";

// The mark lives in host chrome and the document lives in AppFrame, so a reload travels by key.
const reloads = new EventTarget();

export const appReloadKey = (surface: string, environmentId: EnvironmentId, app: AppRef) =>
  JSON.stringify([surface, environmentId, app.projectId, app.appId]);

export function useAppReloadRequest(key: string, reload: () => void) {
  const onReload = useEffectEvent(reload);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribe the mounted document to reload requests from its chrome.
  useEffect(() => {
    const listener = () => onReload();
    reloads.addEventListener(key, listener);
    return () => reloads.removeEventListener(key, listener);
  }, [key]);
}

export function AppProblemIndicator({
  app,
  environmentId,
  reloadKey,
  placement,
}: {
  app: AppRef;
  environmentId: EnvironmentId;
  reloadKey: string;
  placement: "tab" | "header";
}) {
  const input = { projectId: app.projectId, appId: app.appId };
  const history = useEnvironmentQuery(appErrors({ environmentId, input }));
  const { detail } = useAppDetail(app, environmentId);
  const errors = history.data?.errors ?? [];
  if (!errors[0] || !detail.data) return null;
  return (
    <ProblemPopover
      app={detail.data}
      environmentId={environmentId}
      errors={errors}
      placement={placement}
      reloadKey={reloadKey}
      refresh={history.refresh}
    />
  );
}

export function AppPanelTabProblem({
  app,
  surfaceId,
  threadRef,
}: {
  app: AppRef;
  surfaceId: string;
  threadRef: ScopedThreadRef;
}) {
  if (parseInstalledProjectKey(app.appId)) return null;
  return (
    <AppProblemIndicator
      app={app}
      environmentId={threadRef.environmentId}
      reloadKey={appPanelRouteKey(scopedThreadKey(threadRef), surfaceId)}
      placement="tab"
    />
  );
}

function ProblemPopover({
  app,
  environmentId,
  errors,
  placement,
  reloadKey,
  refresh,
}: {
  app: AppSummary;
  environmentId: EnvironmentId;
  errors: ReadonlyArray<AppErrorReport>;
  placement: "tab" | "header";
  reloadKey: string;
  refresh: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const registry = useContext(RegistryContext);
  const canDismiss = useAtomValue(clearAppErrors.permissionAtom(environmentId));
  const edit = useEditApp(app, environmentId);
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [open, setOpen] = useState(false);
  const [dismissFailed, setDismissFailed] = useState(false);
  const [today] = useState(() => new Date().toDateString());
  const latest = errors[0]!;
  const title = gt`${{ name: app.name }} ran into a problem`;
  const at = new Date(latest.at);
  const time = new Intl.DateTimeFormat(
    locale,
    at.toDateString() === today
      ? { timeStyle: "short" }
      : { dateStyle: "short", timeStyle: "short" },
  ).format(at);

  async function dismiss() {
    setDismissFailed(false);
    try {
      await runAppCommand(registry, clearAppErrors, {
        environmentId,
        input: { projectId: app.projectId, appId: app.appId },
      });
      refresh();
      setOpen(false);
    } catch {
      setDismissFailed(true);
    }
  }

  async function reload() {
    // A reload starts clean; the problem reappears if the App reports it again.
    if (canDismiss) await dismiss();
    reloads.dispatchEvent(new Event(reloadKey));
    setOpen(false);
  }

  const details = [
    latest.message,
    latest.call?.sql ? `${latest.call.method}: ${latest.call.sql}` : "",
    latest.stack ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                placement === "tab" ? (
                  <button
                    type="button"
                    data-app-problem=""
                    aria-label={title}
                    className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-muted"
                  />
                ) : (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    data-app-problem=""
                    aria-label={title}
                    className="[-webkit-app-region:no-drag]"
                  />
                )
              }
            />
          }
        >
          {placement === "tab" ? (
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
          ) : (
            <TriangleAlert className="text-warning-foreground" />
          )}
        </TooltipTrigger>
        <TooltipPopup side="bottom">{title}</TooltipPopup>
      </Tooltip>
      <PopoverPopup side="bottom" align="start" width="md" padding="compact">
        <div className="flex flex-col gap-2 py-1 text-sm">
          <div className="flex items-center gap-2">
            <TriangleAlert className="size-4 shrink-0 text-warning-foreground" />
            <PopoverTitle>{title}</PopoverTitle>
          </div>
          <p className="text-muted-foreground text-xs">
            {edit.available
              ? gt`AI can read this error and fix the app.`
              : gt`Reload ${{ name: app.name }} to try again.`}
          </p>
          <div className="flex flex-col gap-1.5 rounded-md bg-muted/60 p-2">
            <code className="line-clamp-4 wrap-anywhere font-mono text-xs">{latest.message}</code>
            <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
              <span className="tabular-nums">
                {errors.length === 1
                  ? time
                  : gt`${{ count: errors.length }} problems · latest ${{ time }}`}
              </span>
              <Button
                size="micro"
                variant="ghost-muted"
                onClick={() => copyToClipboard(details, undefined)}
              >
                {isCopied ? <Check /> : <Copy />}
                {isCopied ? gt`Copied` : gt`Copy details`}
              </Button>
            </div>
          </div>
          {dismissFailed ? (
            <p role="alert" className="text-destructive-foreground text-xs">
              {gt`Could not dismiss the problem.`}
            </p>
          ) : null}
          <div className="flex justify-end gap-1.5 pt-1">
            <Button size="xs" variant="ghost" disabled={!canDismiss} onClick={() => void dismiss()}>
              {gt`Dismiss`}
            </Button>
            {edit.available ? (
              <Button
                size="xs"
                onClick={() => {
                  setOpen(false);
                  edit.repair();
                }}
              >
                <Wrench />
                {gt`Let AI fix it`}
              </Button>
            ) : (
              <Button size="xs" onClick={() => void reload()}>
                <RotateCw />
                {gt`Reload`}
              </Button>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
