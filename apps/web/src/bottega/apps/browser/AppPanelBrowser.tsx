/**
 * [INPUT]: A host-created tab id, browser profile and optional initial web URL.
 * [OUTPUT]: The desktop preview browser with its own tab lifetime and address bar.
 * [POS]: A standalone App panel never creates a conversation or passes the tab to an App.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewTabState } from "@t3tools/contracts/ipc";
import { resolveAddressBarInput, resolveSearchUrlTemplate } from "@t3tools/shared/preview";
import { T, useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { acquireDesktopTab } from "~/browser/desktopTabLifetime";
import { usePreviewWebviewConfig } from "~/browser/previewWebviewConfigState";
import { PreviewChromeRow } from "~/components/preview/PreviewChromeRow";
import { previewBridge } from "~/components/preview/previewBridge";
import {
  preventThumbButtonFocus,
  takeThumbButtonNavigation,
} from "~/components/preview/thumbButtons";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";
import { getClientSettings } from "~/hooks/useSettings";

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
  onTitle,
  onOpen,
}: {
  id: string;
  environmentId: EnvironmentId;
  profileId: string;
  initialUrl: string;
  active: boolean;
  onTitle: (title: string) => void;
  onOpen: (url: string, background: boolean) => void;
}) {
  const gt = useGT();
  const config = usePreviewWebviewConfig(environmentId, profileId);
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<DesktopPreviewTabState>();
  const [address, setAddress] = useState(initialUrl);
  const [reload, setReload] = useState(0);
  const changeTitle = useEffectEvent(onTitle);
  const open = useEffectEvent(onOpen);
  const nav = state?.navStatus;
  const url = nav && nav.kind !== "Idle" && nav.url !== "about:blank" ? nav.url : address;
  const reportFailure = () =>
    toastManager.add({ type: "error", title: gt`Could not open this address` });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The host owns this preview until the tab, not its visibility, ends.
  useEffect(() => {
    if (!previewBridge) return;
    const stop = previewBridge.onStateChange((tabId, next) => {
      if (tabId !== id) return;
      setState(next);
      const status = next.navStatus;
      if (status.kind !== "Idle")
        changeTitle(status.title || URL.parse(status.url)?.hostname || "");
    });
    const unsubscribe = previewBridge.onOpenLink((event) => {
      if (event.tabId === id && safePanelUrl(event.url)) open(event.url, event.background);
    });
    return () => {
      stop();
      unsubscribe();
    };
  }, [id]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the desktop guest's presentation and keyboard focus in sync.
  useEffect(() => {
    if (state?.webContentsId) void previewBridge?.setShown(id, active).catch(() => {});
    if (active && !url) input.current?.focus();
  }, [active, id, state?.webContentsId, url]);
  const attach = useStableCallback((node: HTMLElement) => {
    const lease = acquireDesktopTab(id);
    let disposed = false;
    const register = async () => {
      await lease.ready;
      if (disposed) return;
      const guest = node as HTMLElementTagNameMap["webview"];
      await previewBridge?.registerWebview(id, guest.getWebContentsId());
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
  const back = () => {
    if (state?.canGoBack) void previewBridge?.goBack(id);
  };
  const forward = () => {
    if (state?.canGoForward) void previewBridge?.goForward(id);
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
    setAddress(next);
    if (previewBridge) void previewBridge.navigate(id, next).catch(reportFailure);
    else onTitle(new URL(next).hostname);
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
        canGoBack={!!state?.canGoBack}
        canGoForward={!!state?.canGoForward}
        refreshDisabled={!url}
        onBack={back}
        onForward={forward}
        onSubmit={submit}
        onRefresh={() => (previewBridge ? void previewBridge.refresh(id) : setReload((n) => n + 1))}
        onStopLoading={() => void previewBridge?.stopLoading(id)}
        onOpenInBrowser={
          url && safePanelUrl(url)
            ? () => {
                if (window.desktopBridge) void window.desktopBridge.openExternal(url);
                else window.open(url, "_blank", "noopener,noreferrer");
              }
            : undefined
        }
      />
      {nav?.kind === "LoadFailed" && (
        <p role="alert" className="p-3 text-sm">
          <T>Could not open this address</T>
        </p>
      )}
      {previewBridge
        ? config && (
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
        : address && (
            <iframe
              key={reload}
              title={gt`Browser`}
              sandbox="allow-scripts allow-forms"
              referrerPolicy="no-referrer"
              className="min-h-0 flex-1 border-0"
              src={address}
            />
          )}
    </div>
  );
}
