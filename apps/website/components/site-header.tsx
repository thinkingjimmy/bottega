/**
 * [INPUT]: Uses the locale, optional current path, navigation and download copy, feature links, repository URL, shared icons, and SiteHeaderShell.
 * [OUTPUT]: Exports SiteHeaderFeature and the shared SiteHeader with illustrated links to feature pages, a comparison link, and morphing sticky navigation.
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
  const cards = [
    ...features
      .filter(({ slug }) => slug === "why-all-in-one" || slug === "remote-control")
      .map(({ slug, label, menuCopy }) => ({
        path: `/features/${slug}/`,
        label,
        copy: menuCopy,
        artwork:
          slug === "why-all-in-one" ? <AgentFan prompt={nav.artwork.ask} /> : <RemoteDevices />,
      })),
    {
      path: "/design-notes/",
      label: nav.designNotes,
      copy: nav.designNotesCopy,
      artwork: <ModelPicker copy={nav.artwork} />,
    },
  ];
  const isBlogSection = Boolean(currentPath?.startsWith("/blog/") && currentPath !== "/blog/");

  return (
    <SiteHeaderShell>
      <Link className="site-header-brand" href={localizedPath(locale, "/")} aria-label="Bottega">
        <BottegaWordmark decorative />
      </Link>
      <nav>
        <Disclosure className="nav-menu" navigateLinks>
          <summary className="nav-trigger">
            <span className="nav-trigger-label">{nav.features}</span>
            <span className="nav-trigger-compact">
              <span className="sr-only">{nav.menu}</span>
              <Stroke d={D.menu} size={18} width={1.8} />
            </span>
            <Stroke d={D.chevronDown} size={14} width={1.8} />
          </summary>
          <div className="nav-menu-panel">
            <ul className="nav-feature-grid">
              {cards.map(({ path, label, copy, artwork }) => {
                const current = currentPath === path;
                // Native links scroll back to the top even when the URL already ends in #top.
                const CardLink = current ? "a" : Link;
                return (
                  <li key={path}>
                    <CardLink
                      className="nav-feature"
                      href={current ? "#top" : localizedPath(locale, path)}
                      aria-current={current ? "page" : undefined}
                    >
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
                    </CardLink>
                  </li>
                );
              })}
            </ul>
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
              {links.map(({ path, label }) => (
                <li key={path}>
                  <Link
                    href={localizedPath(locale, path)}
                    aria-current={currentPath === path ? "page" : undefined}
                  >
                    <strong>{label}</strong>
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
          <Glyph d={D.github} size={15} />
          <span>GitHub</span>
        </a>
        {catalog.download ? <DownloadButton copy={catalog.download} variant="nav" /> : null}
      </div>
    </SiteHeaderShell>
  );
}
