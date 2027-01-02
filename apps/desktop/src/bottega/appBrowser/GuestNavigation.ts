/**
 * [INPUT]: Host navigation policy and trusted main-frame clicks in an isolated preload.
 * [OUTPUT]: Host-only link intents and narrowly scoped, confirmed user actions.
 * [POS]: Never installed in a normal preview. No scripts, network responses or credentials are read.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AppBrowserInteraction, AppBrowserManifest } from "@t3tools/contracts/bottega";
import { isEditableOrHiddenElement, normalizeAllowedLink } from "./cardSnapshot.ts";

export const GUEST_NAVIGATION = "bottega:app-browser-navigation";
export type NavigationConfig = {
  manifest: AppBrowserManifest;
  recording: boolean;
  generation: number;
  detail: boolean;
};
type Intent =
  | { kind: "link"; url: string; system: boolean; detail: boolean }
  | { kind: "post-back" };
type Action = AppBrowserInteraction & { generation: number };
const privateArea =
  "form,input,textarea,select,[contenteditable=true],[role=dialog],[aria-modal=true]";

export function isXPost(url: URL | Location) {
  return url.origin === "https://x.com" && /^\/[\w.-]+\/status\/\d+\/?$/.test(url.pathname);
}

export function isPostBackButton(target: Element, url: URL | Location) {
  return (
    isXPost(url) &&
    !target.closest(privateArea + ",article,[role=article]") &&
    !!target.closest(
      '[data-testid="app-bar-back"],header button[aria-label="Back"],header button[aria-label="返回"]',
    )
  );
}

function profile(doc: Document, selector: string) {
  const href = doc.querySelector(selector)?.getAttribute("href");
  const url = href ? URL.parse(href, doc.location.href) : null;
  if (!url || url.origin !== doc.location.origin) return null;
  return /^\/([a-zA-Z0-9_]{1,32})\/?$/.exec(url.pathname)?.[1]?.toLowerCase() ?? null;
}
function permalink(card: Element, manifest: AppBrowserManifest) {
  const links = manifest.observe?.allowedLinks ?? [];
  const canonical = (href: string | null) => normalizeAllowedLink(href, manifest.origin, links);
  const direct = canonical(card.getAttribute("data-href"));
  if (direct) return direct;
  for (const time of card.querySelectorAll("a[href] time")) {
    const path = canonical(time.closest("a")?.getAttribute("href") ?? null);
    if (path) return path;
  }
  return null;
}
function inViewport(el: Element) {
  const viewport = el.ownerDocument.documentElement;
  const box = el.getBoundingClientRect();
  return (
    box.height > 0 &&
    box.width > 0 &&
    box.left < viewport.clientWidth &&
    box.right > 0 &&
    box.top < viewport.clientHeight &&
    box.bottom > 0 &&
    !el.closest('[hidden],[aria-hidden="true"]') &&
    (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ??
      !isEditableOrHiddenElement(el))
  );
}

export function createGuestNavigation(doc: Document, send: (event: Intent | Action) => void) {
  let stop = () => {};
  return {
    configure(config: NavigationConfig) {
      stop();
      const { manifest, recording, detail, generation } = config;
      const { origin, observe } = manifest;
      if (doc.location.origin !== origin) return;
      const rules = recording ? observe?.interactions : undefined;
      const cards = observe?.items.join(",");
      const blocked = () =>
        doc.hidden ||
        doc.location.origin !== origin ||
        !!doc.querySelector("[role=dialog]:not([hidden]),[aria-modal=true]:not([hidden])");
      const eligible = (card: Element) =>
        !!observe &&
        card.closest(observe.scope) &&
        !card.closest(privateArea) &&
        !observe.exclude?.some((selector) => card.closest(selector)) &&
        inViewport(card);
      const account = () => (rules ? profile(doc, rules.profileLink) : null);
      let previous: string | null | undefined;
      let confirmed = false;
      const check = (visible?: Element) => {
        if (!rules || !observe || blocked()) return;
        const user = account();
        if (previous !== user) {
          previous = user;
          send({ kind: "account", account: user, generation });
        }
        if (!user || !detail || !cards || confirmed) return;
        const path = normalizeAllowedLink(doc.location.href, origin, observe.allowedLinks);
        if (!path) return;
        if (visible) {
          if (!visible.isConnected || !eligible(visible) || permalink(visible, manifest) !== path)
            return;
          confirmed = true;
          intersections?.disconnect();
          send({ kind: "opened", account: user, path, generation });
          return;
        }
        intersections?.disconnect();
        for (const card of doc.querySelectorAll(cards)) {
          if (permalink(card, manifest) === path) intersections?.observe(card);
        }
      };
      // Only the browser knows the visible area after clipping by every scroll container.
      const intersections =
        rules && detail
          ? new IntersectionObserver(
              (entries) => {
                for (const { target, isIntersecting, intersectionRect } of entries) {
                  if (isIntersecting && intersectionRect.width > 0 && intersectionRect.height > 0)
                    check(target);
                }
              },
              { threshold: Number.EPSILON },
            )
          : null;
      const changes = new MutationObserver(() => check());
      if (rules) {
        changes.observe(doc, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: detail
            ? ["href", "data-href", "style", "class", "hidden", "aria-hidden"]
            : ["href", "data-href"],
        });
        check();
      }
      const pending = new Set<() => void>();
      const click = (event: MouseEvent) => {
        if (
          !event.isTrusted ||
          event.button !== (event.type === "auxclick" ? 1 : 0) ||
          !event.target ||
          !(event.target instanceof Element) ||
          doc.location.origin !== origin
        )
          return;
        const target = event.target;
        const link = target.closest("a[href]");
        const middle = event.button === 1;
        if (middle && !link) return;
        const system = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || middle;
        // Direct post guests have no X router entry for the feed underneath them.
        if (
          detail &&
          !system &&
          event.type === "click" &&
          !event.defaultPrevented &&
          isPostBackButton(target, doc.location) &&
          !blocked()
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          send({ kind: "post-back" });
          return;
        }
        // Chromium on macOS emits a contextmenu instead of click on a Control-click.
        if (event.type === "contextmenu") {
          const addr = link?.getAttribute("href");
          if (!event.ctrlKey || !addr || URL.parse(addr, doc.location.href)?.origin === origin)
            return;
        }
        const card = cards ? target.closest(cards) : null;
        const path = card && eligible(card) ? permalink(card, manifest) : null;
        if (!link && card && path && rules && !blocked()) {
          for (const [kind, off, on] of [
            ["like", rules.like, rules.unlike],
            ["bookmark", rules.bookmark, rules.unbookmark],
          ] as const) {
            const control = target.closest(off + "," + on);
            if (!control || !card.contains(control)) continue;
            const user = account();
            if (!user) return;
            const saved = control.matches(off);
            const opposite = saved ? on : off;
            if (card.querySelector(opposite)) return;
            // A click alone is not a receipt. Require a stable, reversed control on the same card.
            let settle: number | undefined;
            const observer = new MutationObserver(() => {
              if (!card.querySelector(opposite) || card.querySelector(saved ? off : on)) {
                clearTimeout(settle);
                settle = undefined;
                return;
              }
              settle ??= window.setTimeout(() => {
                if (
                  !blocked() &&
                  card.isConnected &&
                  eligible(card) &&
                  account() === user &&
                  permalink(card, manifest) === path &&
                  card.querySelector(opposite)
                )
                  send({ kind, account: user, path, saved, generation });
                cancel();
              }, 900);
            });
            const cancel = () => {
              observer.disconnect();
              clearTimeout(settle);
              clearTimeout(limit);
              pending.delete(cancel);
            };
            const limit = window.setTimeout(cancel, 8000);
            pending.add(cancel);
            observer.observe(card, { attributes: true, subtree: true, childList: true });
            return;
          }
        }
        const href = link?.getAttribute("href");
        const url = href ? URL.parse(href, doc.location.href) : null;
        if (
          link &&
          (!url || url.username || url.password || !["https:", "http:"].includes(url.protocol))
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (middle && url?.origin === origin) return;
        const ignored = target.closest(
          "button,[role=button],img,video,audio,[role=img]," + privateArea,
        );
        const direct =
          url &&
          normalizeAllowedLink(
            url.href,
            origin,
            observe?.allowedLinks ?? manifest.detailPaths ?? [],
          );
        const destination = ignored
          ? null
          : direct || (!link && !doc.getSelection()?.toString() ? path : null);
        const external = url && url.origin !== origin;
        if (!external && !destination && link?.getAttribute("target") !== "_blank") return;
        const value = destination ? origin + destination : url?.href;
        if (!value) return;
        // Capture before Chromium drops target=_blank on sandboxed webviews. Keep native popups disabled.
        event.preventDefault();
        event.stopImmediatePropagation();
        send({ kind: "link", url: value, system: !!external && system, detail: !!destination });
      };
      doc.addEventListener("click", click, true);
      doc.addEventListener("contextmenu", click, true);
      doc.addEventListener("auxclick", click, true);
      stop = () => {
        doc.removeEventListener("click", click, true);
        doc.removeEventListener("contextmenu", click, true);
        doc.removeEventListener("auxclick", click, true);
        intersections?.disconnect();
        confirmed = true;
        changes.disconnect();
        for (const cancel of pending) cancel();
      };
    },
  };
}
