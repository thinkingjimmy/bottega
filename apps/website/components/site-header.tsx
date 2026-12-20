/**
 * [INPUT]: Uses the current locale, site copy (with optional download copy), feature links, repository URL, and the shared Bottega wordmark and icons.
 * [OUTPUT]: Exports SiteHeaderFeature and the shared SiteHeader with the Bottega wordmark home link, navigation, GitHub link, and optional download control.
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
}: {
  locale: Locale;
  catalog: Pick<SiteCatalog, "nav"> & Partial<Pick<SiteCatalog, "download">>;
  features: readonly SiteHeaderFeature[];
}) {
  const visibleFeatures = features.filter((feature) => !HIDDEN_HEADER_FEATURES.has(feature.slug));

  return (
    <header className="site-header">
      <Link className="site-header-brand" href={localizedPath(locale, "/")} aria-label="Bottega">
        <BottegaWordmark decorative />
      </Link>
      <nav>
        {/* 这一层是客户端的，只为了「点空白处收起」与 Esc；里面的条目仍是
            服务端渲染的，catalog 不进客户端包。 */}
        <Disclosure className="nav-menu">
          <summary
            className="nav-trigger"
            aria-label={catalog.nav.features}
            title={catalog.nav.features}
          >
            <span className="nav-trigger-label">{catalog.nav.features}</span>
            <span className="nav-trigger-compact" aria-hidden="true">
              <Stroke d={D.menu} size={18} width={1.8} />
            </span>
            <Stroke d={glyph("chevronDown")} size={14} width={1.8} />
          </summary>
          <div className="nav-menu-panel">
            <ul>
              {visibleFeatures.map((feature) => (
                <li key={feature.slug}>
                  <Link href={localizedPath(locale, `/features/${feature.slug}/`)}>
                    <FeatureIcon feature={feature} />
                    <span>
                      <strong>{feature.label}</strong>
                      <small>{feature.menuCopy}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="nav-menu-compact-links">
              <li>
                <Link href={localizedPath(locale, "/pricing/")}>
                  <strong>{catalog.nav.pricing}</strong>
                </Link>
              </li>
            </ul>
          </div>
        </Disclosure>
        <Link className="nav-link" href={localizedPath(locale, "/pricing/")}>
          {catalog.nav.pricing}
        </Link>
        <Link className="nav-link" href={localizedPath(locale, "/blog/")}>
          {catalog.nav.blog}
        </Link>
        <Link className="nav-link" href={localizedPath(locale, "/changelog/")}>
          {catalog.nav.changelog}
        </Link>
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
