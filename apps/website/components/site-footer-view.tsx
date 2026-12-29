/**
 * [INPUT]: Uses pre-resolved footer/feature/compare labels, locale and logical path, next/link, icons, horizontal wordmark, language/theme controls, and public release, support and status links.
 * [OUTPUT]: Exports SiteFooterView and SiteFooterCopy for server and client website pages without pulling full translation catalogs into client bundles.
 * [POS]: Pure presentation layer backing SiteFooter across all marketing and utility routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { COMPARE_SLUGS, type CompareSlug } from "@/lib/compare/types";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { REPO, RELEASES_URL } from "@/lib/release";
import { DEVELOPER_X_URL, SUPPORT_EMAIL } from "@/lib/seo/structured-data";
import { FEATURE_SLUGS, type FeatureSlug } from "./features/catalog";
import { BottegaWordmark, D, Glyph, Stroke } from "./icons";
import { LanguageSwitcher } from "./language-switcher";
import { ThemeToggle } from "./theme";

const COPYRIGHT = "Bottega © 2026. All rights reserved.";
const DEVELOPER_X_HANDLE = "@thinkingjimmy";

type FooterLink = { label: string; href: string; external?: boolean };

export interface SiteFooterCopy {
  readonly footer: SiteCatalog["footer"];
  readonly featureLabels: Readonly<Record<FeatureSlug, string>>;
  readonly compareLabels: Readonly<Record<CompareSlug, string>>;
  readonly language: SiteCatalog["language"];
  readonly theme: SiteCatalog["theme"];
}

export function SiteFooterView({
  locale,
  logicalPath,
  copy,
  onSelectLocale,
}: {
  locale: Locale;
  logicalPath: string;
  copy: SiteFooterCopy;
  onSelectLocale?: (locale: Locale) => void;
}) {
  const columns: { heading: string; links: FooterLink[] }[] = [
    {
      heading: copy.footer.groups.product,
      links: [
        ...FEATURE_SLUGS.map((slug) => ({
          label: copy.featureLabels[slug],
          href: localizedPath(locale, `/features/${slug}/`),
        })),
        { label: copy.footer.links.pricing, href: localizedPath(locale, "/pricing/") },
        { label: copy.footer.links.changelog, href: localizedPath(locale, "/changelog/") },
        { label: copy.footer.links.download, href: RELEASES_URL, external: true },
      ],
    },
    {
      heading: copy.footer.groups.compare,
      links: [
        { label: copy.footer.links.compare, href: localizedPath(locale, "/compare/") },
        ...COMPARE_SLUGS.map((slug) => ({
          label: copy.compareLabels[slug],
          href: localizedPath(locale, `/compare/${slug}/`),
        })),
      ],
    },
    {
      heading: copy.footer.groups.resources,
      links: [
        { label: copy.footer.links.blog, href: localizedPath(locale, "/blog/") },
        { label: copy.footer.links.designNotes, href: localizedPath(locale, "/design-notes/") },
        { label: copy.footer.links.privacy, href: localizedPath(locale, "/privacy-policy/") },
        { label: copy.footer.links.terms, href: localizedPath(locale, "/terms-of-service/") },
        { label: copy.footer.links.thanks, href: localizedPath(locale, "/thanks/") },
        { label: "llms.txt", href: "/llms.txt" },
        { label: copy.footer.links.github, href: REPO, external: true },
        { label: copy.footer.links.issues, href: `${REPO}/issues`, external: true },
      ],
    },
  ];

  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div className="footer-brand">
          <div className="footer-brand-top">
            <Link className="footer-brand-link" href={localizedPath(locale, "/")}>
              <BottegaWordmark />
            </Link>
            <p className="footer-tagline">{copy.footer.tagline}</p>
            <div className="footer-contact">
              <p className="mono footer-contact-heading">{copy.footer.contact}</p>
              <div className="footer-contact-links">
                <a
                  className="footer-contact-link"
                  href={`https://status.getbottega.app/${locale}/`}
                >
                  <span className="footer-contact-icon">
                    <Stroke d="M2 12h5l3-9 4 18 3-9h5" size={15} width={1.8} />
                  </span>
                  <span>{copy.footer.links.status}</span>
                </a>
                <a className="footer-contact-link" href={`mailto:${SUPPORT_EMAIL}`}>
                  <span className="footer-contact-icon">
                    <Stroke d={D.mail} size={14} width={1.8} />
                  </span>
                  <span>{SUPPORT_EMAIL}</span>
                </a>
                <a
                  aria-label={`X (${DEVELOPER_X_HANDLE})`}
                  className="footer-contact-link"
                  href={DEVELOPER_X_URL}
                  rel="noreferrer"
                  target="_blank"
                >
                  <span className="footer-contact-icon">
                    <Glyph d={D.xSocial} size={12} />
                  </span>
                  <span>{DEVELOPER_X_HANDLE}</span>
                </a>
              </div>
            </div>
          </div>
          <div className="footer-brand-bottom">
            <div className="footer-preferences">
              <LanguageSwitcher
                locale={locale}
                copy={copy.language}
                logicalPath={logicalPath}
                onSelectLocale={onSelectLocale}
              />
              <ThemeToggle copy={copy.theme} />
            </div>
            <p className="footer-note">{COPYRIGHT}</p>
          </div>
        </div>

        <nav className="footer-columns" aria-label={copy.footer.navigation}>
          {columns.map((column) => (
            <div className="footer-col" key={column.heading}>
              <p className="mono footer-col-heading">{column.heading}</p>
              <ul className="footer-col-list">
                {column.links.map((link) => (
                  <li key={`${column.heading}:${link.href}`}>
                    {link.href.startsWith("/") && !/\.[a-z0-9]+$/i.test(link.href) ? (
                      <Link href={link.href}>{link.label}</Link>
                    ) : (
                      <a
                        href={link.href}
                        rel={link.external ? "noreferrer" : undefined}
                        target={link.external ? "_blank" : undefined}
                      >
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
