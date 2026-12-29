/**
 * [INPUT]: Connected primary environment installed Apps list and paste-link dialog state.
 * [OUTPUT]: The Installed Apps section for AppDirectory with cards and a paste dialog for Bottega and official GitHub links.
 * [POS]: Placed below the built-in Dev section in /apps so users can open installed Apps or paste an install link directly without browser deep-link redirects.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledAppSummary } from "@t3tools/contracts/bottega";
import { parseAppInstallLink, X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { DatabaseIcon, Link2Icon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { MenuItem } from "~/components/ui/menu";
import { InstalledAppCard } from "./InstalledAppCard";
import { InstalledProjectManager } from "./InstalledProjectManager";
import { useInstalledAppsCatalog, type ScopedInstalledAppSummary } from "./useInstalledAppsCatalog";

export function InstalledAppsSection({
  appsOverride,
}: {
  readonly appsOverride?: readonly InstalledAppSummary[] | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const {
    entries: catalogEntries,
    projectEntries,
    primaryEnvironmentId,
  } = useInstalledAppsCatalog();
  const entries: readonly ScopedInstalledAppSummary[] = appsOverride
    ? appsOverride.map((app) => ({
        environmentId: (primaryEnvironmentId ?? "primary") as EnvironmentId,
        app,
      }))
    : catalogEntries;

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [rawLink, setRawLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  function handleLinkSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = parseAppInstallLink(rawLink);
    if (!parsed) {
      setLinkError(
        gt`Use a Bottega install link or an official GitHub repository or release link.`,
      );
      return;
    }
    setLinkError(null);
    setLinkDialogOpen(false);
    setRawLink("");
    void navigate({
      to: "/apps/install/$packageId",
      params: { packageId: parsed.packageId },
      search: parsed.version ? { version: parsed.version } : {},
    });
  }

  return (
    <section className="@container" aria-labelledby="directory-installed-apps">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="directory-installed-apps" className="text-sm font-medium">
          <T>Installed</T>
        </h2>
        <Button
          type="button"
          size="xs"
          variant="outline"
          data-install-from-link-trigger=""
          onClick={() => {
            setLinkError(null);
            setLinkDialogOpen(true);
          }}
        >
          <PlusIcon className="size-3.5" />
          <T>Install from link</T>
        </Button>
      </div>

      {projectEntries.length || entries.length ? (
        <ul className="grid gap-2 @2xl:grid-cols-2">
          {projectEntries.map(({ app, environmentId, environmentLabel }) => (
            <li
              key={JSON.stringify([environmentId, app.installationId, app.snapshotId])}
              className="min-w-0"
            >
              <InstalledProjectManager
                app={app}
                environmentId={environmentId}
                environmentLabel={environmentLabel}
              />
            </li>
          ))}
          {entries.map(({ environmentId, environmentLabel, app }) => {
            const search =
              primaryEnvironmentId && environmentId !== primaryEnvironmentId
                ? { environmentId }
                : {};
            return (
              <li key={JSON.stringify([environmentId, app.installationId])} className="min-w-0">
                <InstalledAppCard
                  app={app}
                  computer={environmentLabel}
                  subtitle={environmentLabel}
                  action={
                    <Link
                      to="/apps/installed/$installationId"
                      params={{ installationId: app.installationId }}
                      search={search}
                      className="rounded-md after:absolute after:inset-0"
                    >
                      <Button
                        size="compact"
                        variant="outline"
                        className="min-w-15"
                        render={<span />}
                      >
                        <T>Open</T>
                        <span className="sr-only"> {app.name}</span>
                      </Button>
                    </Link>
                  }
                >
                  <MenuItem
                    onClick={() =>
                      void navigate({
                        to: "/apps/space/data/$dataId",
                        params: { dataId: app.dataId },
                        search,
                      })
                    }
                  >
                    <DatabaseIcon />
                    <T>Open data in Space</T>
                  </MenuItem>
                </InstalledAppCard>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border/80 bg-card/40 px-4 py-3 text-xs text-muted-foreground">
          <span>
            <T>No installed Apps yet. Paste an official install link to review and install.</T>
          </span>
        </div>
      )}

      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogPopup>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleLinkSubmit}>
            <DialogHeader>
              <DialogTitle>
                <T>Install App from link</T>
              </DialogTitle>
              <DialogDescription>
                <T>
                  Paste a Bottega install link or an official App’s GitHub link. You can review the
                  App before installing.
                </T>
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <div className="space-y-2">
                <label
                  htmlFor="bottega-install-link-input"
                  className="flex items-center gap-1.5 text-xs font-medium"
                >
                  <Link2Icon className="size-3.5 text-muted-foreground" />
                  <T>Install link</T>
                </label>
                <Input
                  id="bottega-install-link-input"
                  value={rawLink}
                  onChange={(event) => {
                    setRawLink(event.target.value);
                    if (linkError) setLinkError(null);
                  }}
                  placeholder={`https://github.com/${X_APP_SOURCE.repo}`}
                  autoFocus
                />
                {linkError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {linkError}
                  </p>
                ) : null}
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>
                <T>Cancel</T>
              </DialogClose>
              <Button type="submit" disabled={rawLink.trim().length === 0}>
                <T>Review install</T>
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </section>
  );
}
