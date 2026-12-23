/**
 * [INPUT]: Uses the locale, optional current path, navigation and download copy, feature links, repository URL, and shared icons.
 * [OUTPUT]: Exports SiteHeaderFeature and the shared SiteHeader with four top-level links, a two-section Features dropdown (core pillars + deeper design/guide/compare links), GitHub link, and optional download control.
 * [POS]: Persistent navigation at the top of every website page, including utility routes that omit the download action.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";

import type { FeatureRecord } from "./features/catalog";
import { FeatureIcon } from "./features/feature-icon";
import { Disclosure } from "./disclosure";
import { DownloadButton } from "./download";
import { BottegaWordmark, D, Glyph, Stroke, glyph } from "./icons";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { REPO } from "@/lib/release";

export type SiteHeaderFeature = Pick<FeatureRecord, "slug" | "icon" | "label" | "menuCopy">;

const HIDDEN_HEADER_FEATURES: ReadonlySet<FeatureRecord["slug"]> = new Set([
  "apps",
  "customizable",
]);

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
  const visibleFeatures = features.filter((feature) => !HIDDEN_HEADER_FEATURES.has(feature.slug));
  const links = [
    { path: "/pricing/", label: catalog.nav.pricing },
    { path: "/blog/", label: catalog.nav.blog },
    { path: "/changelog/", label: catalog.nav.changelog },
  ];
  const exploreLinks = [
    {
      path: "/blog/topic/craft/",
      icon: D.sparkle,
      label: catalog.nav.craft,
      copy: catalog.nav.craftCopy,
    },
    {
      path: "/design-notes/",
      icon: D.sliders,
      label: catalog.nav.designNotes,
      copy: catalog.nav.designNotesCopy,
    },
    {
      path: "/compare/",
      icon: D.columns3,
      label: catalog.nav.compare,
      copy: catalog.nav.compareCopy,
    },
  ];
  const isBlogSection = Boolean(currentPath?.startsWith("/blog/") && currentPath !== "/blog/");

  return (
    <header className="site-header">
      <Link className="site-header-brand" href={localizedPath(locale, "/")} aria-label="Bottega">
        <BottegaWordmark decorative />
      </Link>
      <nav>
        {/* 这一层是客户端的，只为了「点空白处收起」与 Esc；里面的条目仍是
            服务端渲染的，catalog 不进客户端包。 */}
        <Disclosure className="nav-menu">
          <summary className="nav-trigger">
            <span className="nav-trigger-label">{catalog.nav.features}</span>
            <span className="nav-trigger-compact">
              <span className="sr-only">{catalog.nav.menu}</span>
              <Stroke d={D.menu} size={18} width={1.8} />
            </span>
            <Stroke d={glyph("chevronDown")} size={14} width={1.8} />
          </summary>
          <div className="nav-menu-panel">
            <ul>
              {visibleFeatures.map((feature) => {
                const featurePath = `/features/${feature.slug}/`;
                return (
                  <li key={feature.slug}>
                    <Link
                      href={localizedPath(locale, featurePath)}
                      aria-current={currentPath === featurePath ? "page" : undefined}
                    >
                      <FeatureIcon feature={feature} />
                      <span>
                        <strong>{feature.label}</strong>
                        <small>{feature.menuCopy}</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="nav-menu-secondary">
              <p className="mono nav-menu-section-label">{catalog.nav.exploreLabel}</p>
              <ul>
                {exploreLinks.map(({ path, icon, label, copy }) => (
                  <li key={path}>
                    <Link
                      href={localizedPath(locale, path)}
                      aria-current={currentPath === path ? "page" : undefined}
                    >
                      <Stroke d={icon} size={17} width={1.8} />
                      <span>
                        <strong>{label}</strong>
                        <small>{copy}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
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
    </header>
  );
}
