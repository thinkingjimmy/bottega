/**
 * [INPUT]: Uses the locale, optional current path, navigation and download copy, feature links, repository URL, shared icons, and SiteHeaderShell.
 * [OUTPUT]: Exports SiteHeaderFeature and the shared SiteHeader with illustrated desktop navigation and a grouped mobile menu.
 * [POS]: Persistent navigation at the top of every website page, including utility routes that omit the download action.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";

import type { FeatureRecord } from "./features/catalog";
import { AgentFan, CompareMarks, ModelPicker, RemoteDevices } from "./features/menu-artwork";
import { Disclosure } from "./disclosure";
import { DownloadButton } from "./download";
import { BottegaWordmark, D, Glyph, Stroke } from "./icons";
import { SiteHeaderShell } from "./site-header-shell";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { REPO } from "@/lib/release";

export type SiteHeaderFeature = Pick<FeatureRecord, "slug" | "label" | "menuCopy">;

export function SiteHeader({
  locale,
  catalog,
  features,
  currentPath,
}: {
  locale: Locale;
  catalog: Pick<SiteCatalog, "nav"> & Partial<Pick<SiteCatalog, "download">>;
  features: readonly SiteHeaderFeature[];
  currentPath?: string;
}) {
  const { nav } = catalog;
  const links = [
    { path: "/pricing/", label: nav.pricing },
    { path: "/blog/", label: nav.blog },
    { path: "/changelog/", label: nav.changelog },
  ];
  const compactLinks = [{ path: "/compare/", label: nav.compareShort }, ...links];
  const cards = [
    ...features.map(({ slug, label, menuCopy }) => ({
      path: `/features/${slug}/`,
      label,
      copy: menuCopy,
      icon: slug === "why-all-in-one" ? D.grid : D.smartphone,
      artwork:
        slug === "why-all-in-one" ? <AgentFan prompt={nav.artwork.ask} /> : <RemoteDevices />,
    })),
    {
      path: "/design-notes/",
      label: nav.designNotes,
      copy: nav.designNotesCopy,
      icon: D.sliders,
      artwork: <ModelPicker copy={nav.artwork} />,
    },
  ];
  const isBlogSection = Boolean(currentPath?.startsWith("/blog/") && currentPath !== "/blog/");

  function featureLinks(layout: "illustrated" | "compact") {
    const compact = layout === "compact";
    return cards.map(({ path, label, icon, copy, artwork }) => {
      const current = currentPath === path;
      // Native links scroll back to the top even when the URL already ends in #top.
      const CardLink = current ? "a" : Link;
      return (
        <li key={path}>
          <CardLink
            className={compact ? "nav-feature-link" : "nav-feature"}
            href={current ? "#top" : localizedPath(locale, path)}
            aria-current={current ? "page" : undefined}
          >
            {compact ? (
              <>
                <Stroke d={icon} size={19} width={1.7} />
                {label}
              </>
            ) : (
              <>
                <span className="nav-visual" aria-hidden="true">
                  {artwork}
                </span>
                <span className="nav-caption">
                  <strong>
                    {label}
                    <Stroke d={D.arrowRight} size={16} width={1.8} />
                  </strong>
                  <small>{copy}</small>
                </span>
              </>
            )}
          </CardLink>
        </li>
      );
    });
  }

  return (
    <SiteHeaderShell>
      <Link className="site-header-brand" href={localizedPath(locale, "/")} aria-label="Bottega">
        <BottegaWordmark decorative />
      </Link>
      <nav>
        <Disclosure className="nav-menu" navigateLinks>
          <summary className="nav-trigger">
            <span className="nav-trigger-label">{nav.features}</span>
            <span className="nav-trigger-compact">{nav.menu}</span>
            <Stroke d={D.chevronDown} size={14} width={1.8} />
          </summary>
          <div className="nav-menu-panel">
            <ul className="nav-feature-grid">{featureLinks("illustrated")}</ul>
            <Link
              className="nav-compare"
              href={localizedPath(locale, "/compare/")}
              aria-current={currentPath === "/compare/" ? "page" : undefined}
            >
              <CompareMarks />
              {nav.compare}
              <Stroke d={D.arrowRight} size={17} width={1.8} />
            </Link>
            <ul className="nav-menu-compact-links">
              <li>
                <details suppressHydrationWarning>
                  <summary className="nav-compact-row">
                    {nav.features}
                    <span className="nav-feature-toggle" aria-hidden="true" />
                  </summary>
                  <ul>{featureLinks("compact")}</ul>
                </details>
              </li>
              {compactLinks.map(({ path, label }) => (
                <li key={path}>
                  <Link
                    className="nav-compact-row"
                    href={localizedPath(locale, path)}
                    aria-current={currentPath === path ? "page" : undefined}
                    data-section-active={path === "/blog/" && isBlogSection ? "true" : undefined}
                  >
                    {label}
                    <Stroke d={D.arrowRight} size={20} width={1.7} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Disclosure>
        {links.map(({ path, label }) => (
          <Link
            key={path}
            className="nav-link"
            href={localizedPath(locale, path)}
            aria-current={currentPath === path ? "page" : undefined}
            data-section-active={path === "/blog/" && isBlogSection ? "true" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="header-actions">
        <a
          className="header-github"
          href={REPO}
          rel="noreferrer"
          target="_blank"
          aria-label="GitHub"
        >
          <Glyph d={D.github} size={16} />
          <span>GitHub</span>
        </a>
        {catalog.download ? <DownloadButton copy={catalog.download} variant="nav" /> : null}
      </div>
    </SiteHeaderShell>
  );
}
