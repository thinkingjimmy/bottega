/**
 * [INPUT]: The saved connections, the desktop app's answer about a proxy, and the clipboard.
 * [OUTPUT]: A toast after repeated short drops behind a proxy, and a dialog with rules to copy.
 * [POS]: Mounted once at the root of the desktop app. A browser cannot see a proxy, so it never shows there.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, Var, msg, part, plural, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { DialogWindow } from "~/components/DialogWindow";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { toastManager } from "~/components/ui/toast";
import { stackedThreadToast } from "~/components/ui/toastHelpers";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { type EnvironmentPresentation, useEnvironments } from "~/state/environments";
import { environmentSession } from "~/state/session";

import {
  createUnsteadyConnectionTracker,
  DIRECT_RULES,
  isConnectTunnel,
  PROXY_HINT_PAUSE_MS,
} from "./unsteadyConnection.logic";

const PAUSED_UNTIL_KEY = "bottega.connect.proxy-hint-paused-until";
const TOAST_VISIBLE_MS = 12_000;

const tracker = createUnsteadyConnectionTracker();

interface UnsteadyConnection {
  readonly label: string;
  readonly httpBaseUrl: string;
  readonly drops: number;
}

function ConnectionWatcher({
  environment,
  onUnsteady,
}: {
  readonly environment: EnvironmentPresentation;
  readonly onUnsteady: (event: UnsteadyConnection) => void;
}) {
  const { connection, environmentId, label } = environment;
  // Both read as reconnecting, and neither is a dropped connection.
  const waitsForUser = connection.awaitingApproval === true || connection.signInMissing === true;
  const phase = waitsForUser ? "available" : connection.phase;
  const prepared = Option.getOrNull(
    useAtomValue(environmentSession.preparedConnectionValueAtom(environmentId)),
  );
  const httpBaseUrl = prepared?.httpBaseUrl ?? null;
  const overTunnel = httpBaseUrl === null ? null : isConnectTunnel(httpBaseUrl);
  // A connection can be back before its address is, or on another route.
  const lastTunnel = useRef<string | null>(null);
  const report = useEffectEvent((drops: number) => {
    if (lastTunnel.current !== null) onUnsteady({ label, httpBaseUrl: lastTunnel.current, drops });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- counts the transitions of one connection, which no render reads
  useEffect(() => {
    if (overTunnel) lastTunnel.current = httpBaseUrl;
    const drops = tracker.observe(environmentId, phase, overTunnel, Date.now());
    if (drops !== null) report(drops);
  }, [environmentId, phase, overTunnel, httpBaseUrl]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a removed computer takes its count with it
  useEffect(() => () => tracker.forget(environmentId), [environmentId]);
  return null;
}

export function UnsteadyConnectionHint() {
  const gt = useGT();
  const { environments } = useEnvironments();
  const [computer, setComputer] = useState<string | null>(null);
  const toastId = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the wake of the computer is an event of the desktop app
  useEffect(() => window.desktopBridge?.onSystemResume?.(() => tracker.systemWoke(Date.now())), []);

  const pause = () =>
    writeLocalStorageValue(
      PAUSED_UNTIL_KEY,
      () => Date.now() + PROXY_HINT_PAUSE_MS,
      0,
      Schema.Number,
    );
  const isPaused = () => Date.now() < readLocalStorageValue(PAUSED_UNTIL_KEY, 0, Schema.Number);
  const offer = async ({ label, httpBaseUrl, drops }: UnsteadyConnection) => {
    if (isPaused()) return;
    if (!(await window.desktopBridge?.usesNetworkProxy?.(httpBaseUrl).catch(() => false))) return;
    // The user can answer an earlier toast in the meantime.
    if (isPaused()) return;
    if (toastId.current !== null) toastManager.close(toastId.current);
    toastId.current = toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: gt`Connection is unsteady`,
        description: gt`Disconnected from ${{ computer: label }} ${plural(
          { count: drops },
          { one: part`${{ count: drops }} time`, other: part`${{ count: drops }} times` },
        )}. Your proxy may be the cause.`,
        timeout: 0,
        actionProps: {
          children: gt`How to fix`,
          "aria-haspopup": "dialog",
          onClick: () => {
            pause();
            if (toastId.current !== null) toastManager.close(toastId.current);
            setComputer(label);
          },
        },
        data: { hideCopyButton: true, dismissAfterVisibleMs: TOAST_VISIBLE_MS, onClose: pause },
      }),
    );
  };

  return (
    <>
      {environments.map((environment) => (
        <ConnectionWatcher
          key={environment.environmentId}
          environment={environment}
          onUnsteady={(event) => void offer(event)}
        />
      ))}
      <DialogWindow open={computer !== null} onWindowClosed={() => setComputer(null)}>
        <DirectRulesDialog computer={computer} onClose={() => setComputer(null)} />
      </DialogWindow>
    </>
  );
}

function DirectRulesDialog({
  computer,
  onClose,
}: {
  /** The name of the computer that drops, or null while the dialog is closed. */
  readonly computer: string | null;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "proxy rules",
      unavailableMessage: msg("Clipboard API is unavailable while copying the proxy rules."),
      failureMessage: msg("Failed to copy the proxy rules to the clipboard."),
    },
    onError: (error) =>
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not copy the rules`,
          description: thrownErrorMessage(error, m) ?? error.message,
        }),
      ),
  });
  // The name stays while the dialog closes.
  const [shown, setShown] = useState(computer);
  if (computer !== null && computer !== shown) setShown(computer);
  return (
    <Dialog open={computer !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Keep Bottega off your proxy</T>
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            <T>
              When your proxy stalls, Bottega disconnects too. Add these rules at the top of your
              proxy app.
            </T>
          </p>
        </DialogHeader>
        <DialogPanel scrollFade={false}>
          <pre className="overflow-x-auto rounded-lg bg-muted px-3.5 py-3 font-mono text-xs leading-6 select-text">
            {DIRECT_RULES}
          </pre>
          <p className="mt-3 text-xs text-muted-foreground">
            <T>
              They work in Clash, Surge and Shadowrocket. In other apps, connect to these four
              domains directly.
            </T>
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            <T>
              If <Var>{shown}</Var> uses a proxy too, add them there as well. If nothing improves,
              remove them.
            </T>
          </p>
        </DialogPanel>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            <T>Close</T>
          </Button>
          <Button onClick={() => copyToClipboard(DIRECT_RULES, undefined)}>
            {/* Both labels take their place, so the button keeps its width. */}
            <span className="grid *:col-start-1 *:row-start-1">
              <span aria-hidden={isCopied} className={cn(isCopied && "invisible")}>
                <T>Copy rules</T>
              </span>
              <span aria-hidden={!isCopied} className={cn(!isCopied && "invisible")}>
                <T>Copied</T>
              </span>
            </span>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
