/**
 * [INPUT]: A host-created tab id, browser profile and optional initial web URL.
 * [OUTPUT]: A desktop preview guest or sandboxed web tab with independent address history.
 * [POS]: A standalone App panel never creates a conversation or passes the tab to an App.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewTabState } from "@t3tools/contracts/ipc";
import { resolveAddressBarInput, resolveSearchUrlTemplate } from "@t3tools/shared/preview";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { acquireDesktopTab } from "~/browser/desktopTabLifetime";
import { usePreviewWebviewConfig } from "~/browser/previewWebviewConfigState";
import { PreviewChromeRow } from "~/components/preview/PreviewChromeRow";
import { previewBridge as desktopPreview } from "~/components/preview/previewBridge";
import {
  preventThumbButtonFocus,
  takeThumbButtonNavigation,
} from "~/components/preview/thumbButtons";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import { getClientSettings } from "~/hooks/useSettings";
import { isAppWindowPath } from "../routes/appWindowPath";

// Independent App windows cannot create webviews or call preview IPC.
export const appPreviewBridge =
  typeof window !== "undefined" && isAppWindowPath(window.location.pathname)
    ? null
    : desktopPreview;

export function safePanelUrl(raw: string) {
  const url = URL.parse(raw);
  return url && !url.username && !url.password && ["http:", "https:"].includes(url.protocol)
    ? url.href
    : null;
}

export function AppPanelBrowser({
  id,
  environmentId,
  profileId,
  initialUrl,
  active,
  workspaceActive = true,
  onTitle,
  onOpen,
}: {
  id: string;
  environmentId: EnvironmentId;
  profileId: string;
  initialUrl: string;
  active: boolean;
  workspaceActive?: boolean;
  onTitle: (title: string) => void;
  onOpen: (url: string, background: boolean) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<DesktopPreviewTabState>();
  const [{ entries, index }, setHistory] = useState(() => ({
    entries: initialUrl ? [initialUrl] : [],
    index: initialUrl ? 0 : -1,
  }));
  const address = entries[index] ?? "";
  const [reload, setReload] = useState(0);
  const changeTitle = useEffectEvent(onTitle);
  const open = useEffectEvent(onOpen);
  const nav = state?.navStatus;
  const url = nav && nav.kind !== "Idle" && nav.url !== "about:blank" ? nav.url : address;
  const reportFailure = () =>
    toastManager.add({ type: "error", title: gt`Could not open this address` });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The host owns this preview until the tab, not its visibility, ends.
  useEffect(() => {
    if (!appPreviewBridge) return;
    const stop = appPreviewBridge.onStateChange((tabId, next) => {
      if (tabId !== id) return;
      setState(next);
      const status = next.navStatus;
      if (status.kind !== "Idle")
        changeTitle(status.title || URL.parse(status.url)?.hostname || "");
    });
    const unsubscribe = appPreviewBridge.onOpenLink((event) => {
      if (event.tabId === id && safePanelUrl(event.url)) open(event.url, event.background);
    });
    return () => {
      stop();
      unsubscribe();
    };
  }, [id]);
  const mutedByWorkspace = useRef(false);
  const muted = state?.audioMuted;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Mute the native tab while hidden and preserve the user's mute choice.
  useLayoutEffect(() => {
    const bridge = appPreviewBridge;
    if (!bridge || muted === undefined) return;
    // Registration or an earlier unmute can arrive after the next switch away.
    if (workspaceActive ? !mutedByWorkspace.current : muted) return;
    mutedByWorkspace.current = !workspaceActive;
    void bridge.setAudioMuted(id, !workspaceActive).catch(() => {});
  }, [id, muted, workspaceActive]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focus the address bar when a blank tab becomes active.
  useEffect(() => {
    if (active && !url) input.current?.focus();
  }, [active, url]);
  const attach = useStableCallback((node: HTMLElement) => {
    const lease = acquireDesktopTab(id);
    let disposed = false;
    const register = async () => {
      await lease.ready;
      if (disposed) return;
      const guest = node as HTMLElementTagNameMap["webview"];
      await appPreviewBridge?.registerWebview(id, guest.getWebContentsId());
    };
    const ready = () => {
      void register().catch(reportFailure);
    };
    node.addEventListener("dom-ready", ready, { once: true });
    return () => {
      disposed = true;
      node.removeEventListener("dom-ready", ready);
      lease.release();
    };
  });
  // Cross-origin frames expose only addresses submitted through this host.
  const visit = (position: number) => {
    const next = entries[position];
    if (!next) return;
    setHistory({ entries, index: position });
    onTitle(new URL(next).hostname);
  };
  const back = () => {
    if (!appPreviewBridge) visit(index - 1);
    else if (state?.canGoBack) void appPreviewBridge.goBack(id);
  };
  const forward = () => {
    if (!appPreviewBridge) visit(index + 1);
    else if (state?.canGoForward) void appPreviewBridge.goForward(id);
  };
  const submit = (raw: string) => {
    let next: string | null;
    try {
      next = safePanelUrl(
        resolveAddressBarInput(raw, resolveSearchUrlTemplate(getClientSettings())),
      );
    } catch {
      reportFailure();
      return;
    }
    if (!next) {
      reportFailure();
      return;
    }
    if (appPreviewBridge) {
      setHistory({ entries: [next], index: 0 });
      void appPreviewBridge.navigate(id, next).catch(reportFailure);
    } else if (next === address) {
      setReload((n) => n + 1);
    } else {
      setHistory({ entries: [...entries.slice(0, index + 1), next], index: index + 1 });
      onTitle(new URL(next).hostname);
    }
  };
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onMouseDown={preventThumbButtonFocus}
      onMouseUp={(event) =>
        takeThumbButtonNavigation(event, (d) => (d === "back" ? back() : forward()))
      }
    >
      <PreviewChromeRow
        url={url}
        urlInputRef={input}
        loading={nav?.kind === "Loading"}
        loadSucceeded={nav?.kind === "Success"}
        canGoBack={appPreviewBridge ? !!state?.canGoBack : index > 0}
        canGoForward={appPreviewBridge ? !!state?.canGoForward : index + 1 < entries.length}
        refreshDisabled={!url}
        onBack={back}
        onForward={forward}
        onSubmit={submit}
        onRefresh={() =>
          appPreviewBridge ? void appPreviewBridge.refresh(id) : setReload((n) => n + 1)
        }
        onStopLoading={() => void appPreviewBridge?.stopLoading(id)}
        onOpenInBrowser={
          url && safePanelUrl(url)
            ? () => {
                if (window.desktopBridge) {
                  void window.desktopBridge.openExternal(url).then((opened) => {
                    if (!opened) reportFailure();
                  }, reportFailure);
                } else window.open(url, "_blank", "noopener,noreferrer");
              }
            : undefined
        }
      />
      {nav?.kind === "LoadFailed" && (
        <p role="alert" className="p-3 text-sm">
          <T>Could not open this address</T>
        </p>
      )}
      {appPreviewBridge ? (
        <DesktopGuest
          id={id}
          environmentId={environmentId}
          profileId={profileId}
          initialUrl={initialUrl}
          attach={attach}
        />
      ) : (
        address && (
          <iframe
            key={reload}
            title={gt`Browser`}
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            className="min-h-0 flex-1 border-0"
            src={address}
          />
        )
      )}
    </div>
  );
}

function DesktopGuest({
  id,
  environmentId,
  profileId,
  initialUrl,
  attach,
}: {
  id: string;
  environmentId: EnvironmentId;
  profileId: string;
  initialUrl: string;
  attach: (node: HTMLElement) => () => void;
}) {
  const config = usePreviewWebviewConfig(environmentId, profileId);
  return (
    config && (
      <webview
        ref={attach}
        src={initialUrl || "about:blank"}
        {...({ allowpopups: "true" } as unknown as { allowpopups?: boolean })}
        partition={config.partition}
        webpreferences={config.webPreferences}
        {...(config.preloadUrl ? { preload: config.preloadUrl } : {})}
        data-preview-tab={id}
        className="min-h-0 w-full flex-1 border-0"
      />
    )
  );
}
