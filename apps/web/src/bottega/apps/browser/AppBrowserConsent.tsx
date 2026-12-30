/**
 * [INPUT]: Validated AppBrowserManifest, active browser profile metadata, and user decision callbacks.
 * [OUTPUT]: Host consent for viewing, recording visible cards and any requested image previews.
 * [POS]: Permission gate rendered by AppBrowserShell before loading a website or starting card observation.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AppBrowserManifest } from "@t3tools/contracts/bottega";
import { T, Var } from "gt-react";
import { GlobeIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "../../../components/ui/button";

export interface AppBrowserConsentProps {
  readonly appName: string;
  readonly manifest: AppBrowserManifest;
  readonly profileLabel: string;
  readonly incognito: boolean;
  readonly cancelled: boolean;
  readonly onAllowAndRecord: () => void;
  readonly onBrowseOnly: () => void;
  readonly onCancel: () => void;
  readonly onReopenPrompt: () => void;
}

export function AppBrowserConsent({
  appName,
  manifest,
  profileLabel,
  incognito,
  cancelled,
  onAllowAndRecord,
  onBrowseOnly,
  onCancel,
  onReopenPrompt,
}: AppBrowserConsentProps) {
  const hostname = URL.parse(manifest.origin)?.hostname ?? manifest.origin;
  const canObserve = Boolean(manifest.observe) && !incognito;

  if (cancelled) {
    return (
      <div
        data-app-browser-consent="cancelled"
        className="flex min-h-0 flex-1 items-center justify-center p-6"
      >
        <div className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center shadow-xs">
          <GlobeIcon className="size-8 text-muted-foreground" />
          <h2 className="text-base font-medium">
            <T>
              <Var>{appName}</Var> is closed
            </T>
          </h2>
          <p className="text-sm text-muted-foreground">
            <T>
              The site was not loaded. Open it whenever you want to browse <Var>{hostname}</Var>.
            </T>
          </p>
          <Button type="button" onClick={onReopenPrompt}>
            <T>
              Open <Var>{appName}</Var>
            </T>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-app-browser-consent="prompt"
      className="flex min-h-0 flex-1 items-center justify-center p-6"
    >
      <div className="flex w-full max-w-lg flex-col gap-4 rounded-xl border border-border bg-card p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
            <ShieldCheckIcon className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">
              <T>
                Open <Var>{appName}</Var> in the built-in browser
              </T>
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>
                Uses your local &ldquo;<Var>{profileLabel}</Var>&rdquo; browser profile for{" "}
                <Var>{hostname}</Var>. Existing logins are shared; signing out affects other pages
                using the same profile.
              </T>
            </p>
          </div>
        </div>

        {manifest.observe ? (
          <div className="rounded-lg border border-border/70 bg-muted/40 p-3.5 text-sm text-foreground">
            {incognito ? (
              <p className="text-muted-foreground">
                <T>
                  Recording is unavailable in an incognito browser profile. You can still browse{" "}
                  <Var>{hostname}</Var> without recording.
                </T>
              </p>
            ) : (
              <>
                <p>
                  <T>
                    When recording is enabled, <Var>{appName}</Var> can read visible cards on{" "}
                    <Var>{manifest.observe.paths.join(", ")}</Var>.
                  </T>
                </p>
                {manifest.observe.interactions && (
                  <p className="mt-1.5">
                    <T>
                      It can also save your public handle, posts you open, and changes you make to
                      likes and bookmarks on these cards and their details.
                    </T>
                  </p>
                )}
                {manifest.observe.thumbnails?.cache ? (
                  <p className="mt-1.5">
                    <T>
                      It can save high-resolution previews of images and video covers from{" "}
                      <Var>{new URL(manifest.observe.thumbnails.origin).hostname}</Var> on this
                      computer.
                    </T>
                  </p>
                ) : manifest.observe.thumbnails ? (
                  <p className="mt-1.5">
                    <T>
                      It can also save thumbnails of images and video covers from{" "}
                      <Var>{new URL(manifest.observe.thumbnails.origin).hostname}</Var>.
                    </T>
                  </p>
                ) : null}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  <T>
                    Login pages, messages, forms, password inputs, dialogs, and other pages stay
                    excluded. You can pause or revoke recording at any time.
                  </T>
                </p>
              </>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onCancel}>
            <T>Cancel</T>
          </Button>
          {canObserve ? (
            <>
              <Button type="button" variant="outline" onClick={onBrowseOnly}>
                <T>Browse only</T>
              </Button>
              <Button type="button" onClick={onAllowAndRecord}>
                <T>Allow and record</T>
              </Button>
            </>
          ) : (
            <Button type="button" onClick={onBrowseOnly}>
              <T>Open site</T>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
