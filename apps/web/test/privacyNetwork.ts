/**
 * [INPUT]: The Playwright page and browser context for the privacy test.
 * [OUTPUT]: Browser commands that collect unexpected destinations and block external traffic.
 * [POS]: Network observation for the Web client's privacy regression test.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BrowserContext, Page, Request, Route } from "playwright";

const audits = new WeakMap<Page, () => Promise<string[]>>();

function isLinkIcon(request: Request, url: URL): boolean {
  // The "Link icons" row in docs/bottega/privacy.md:45 permits Google's icon service.
  // Update that document before adding any exception here.
  return (
    request.resourceType() === "image" &&
    request.method() === "GET" &&
    ((url.origin === "https://www.google.com" && url.pathname === "/s2/favicons") ||
      (url.origin === "https://t2.gstatic.com" && url.pathname === "/faviconV2"))
  );
}

export const privacyNetworkCommands = {
  async startPrivacyAudit({ page, context }: { page: Page; context: BrowserContext }) {
    const host = new URL(page.url()).host;
    const unexpected = new Set<string>();
    const isExternalHttp = (url: URL) => /^https?:$/.test(url.protocol) && url.host !== host;
    const observeHttp = (request: Request) => {
      const url = new URL(request.url());
      if (isExternalHttp(url) && !isLinkIcon(request, url)) {
        unexpected.add(`${request.method()} ${url.origin}${url.pathname}`);
      }
    };
    const interceptHttp = (route: Route) =>
      isLinkIcon(route.request(), new URL(route.request().url()))
        ? route.fulfill({ status: 204 })
        : route.abort();

    const observeSocket = (socket: { url: () => string }) => {
      const url = new URL(socket.url());
      if (url.host !== host) unexpected.add(`WebSocket ${url.origin}${url.pathname}`);
    };

    // Observe request events as well as intercepting them so redirects are counted.
    context.on("request", observeHttp);
    page.on("websocket", observeSocket);
    await context.route(isExternalHttp, interceptHttp);
    await context.routeWebSocket(
      (url) => url.host !== host,
      (socket) => {
        observeSocket(socket);
        return socket.close();
      },
    );

    audits.set(page, async () => {
      // Vitest disposes the isolated context and its WebSocket routes after this file.
      context.off("request", observeHttp);
      page.off("websocket", observeSocket);
      await context.unroute(isExternalHttp, interceptHttp);
      return [...unexpected].sort();
    });
  },

  async finishPrivacyAudit({ page }: { page: Page }) {
    const finish = audits.get(page);
    if (!finish) throw new Error("The privacy audit was not started.");
    const requests = await finish();
    audits.delete(page);
    return requests;
  },
};
