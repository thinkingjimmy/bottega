/**
 * [INPUT]: Optional download section, localized link labels, site icons, route and preference controls.
 * [OUTPUT]: SiteFooterView and SiteFooterCopy with four navigation groups and a shared legal row.
 * [POS]: Server and client footers share one set of links across desktop columns and mobile disclosures.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { COMPARE_SLUGS, type CompareSlug } from "@/lib/compare/types";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { REPO, RELEASES_URL } from "@/lib/release";
import { DEVELOPER_X_URL, SUPPORT_EMAIL } from "@/lib/seo/structured-data";
import { FEATURE_SLUGS, type FeatureSlug } from "./features/catalog";
import { BottegaWordmark, D, Glyph, Stroke } from "./icons";
import { LanguageSwitcher } from "./language-switcher";
import { ThemeToggle } from "./theme";

const DEVELOPER_X_HANDLE = "@thinkingjimmy";

type FooterLink = {
  label: string;
  href: string;
  external?: boolean;
  icon?: ReactNode;
  ariaLabel?: string;
};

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
  children,
  onSelectLocale,
}: {
  locale: Locale;
  logicalPath: string;
  copy: SiteFooterCopy;
  children?: ReactNode;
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
        { label: copy.footer.links.releases, href: RELEASES_URL, external: true },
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
        { label: copy.footer.links.thanks, href: localizedPath(locale, "/thanks/") },
        { label: "llms.txt", href: "/llms.txt" },
        { label: copy.footer.links.github, href: REPO, external: true },
      ],
    },
    {
      heading: copy.footer.groups.support,
      links: [
        {
          label: copy.footer.links.status,
          href: `https://status.getbottega.app/${locale}/`,
          icon: <Stroke d="M2 12h5l3-9 4 18 3-9h5" size={15} width={1.8} />,
        },
        {
          label: SUPPORT_EMAIL,
          href: `mailto:${SUPPORT_EMAIL}`,
          icon: <Stroke d={D.mail} size={14} width={1.8} />,
        },
        {
          label: DEVELOPER_X_HANDLE,
          ariaLabel: `X (${DEVELOPER_X_HANDLE})`,
          href: DEVELOPER_X_URL,
          external: true,
          icon: <Glyph d={D.xSocial} size={12} />,
        },
        {
          label: copy.footer.links.issues,
          href: `${REPO}/issues`,
          external: true,
          icon: <Stroke d={D.circleDot} size={15} width={1.8} />,
        },
      ],
    },
  ];

  return (
    <footer className="site-footer">
      {children}
      <nav className="footer-columns" aria-label={copy.footer.navigation}>
        {columns.map((column) => (
          <details className="footer-col" key={column.heading}>
            <summary>
              {column.heading}
              <Stroke d={D.plus} size={17} width={1.7} />
            </summary>
            <h2 className="mono footer-col-heading">{column.heading}</h2>
            <ul className="footer-col-list">
              {column.links.map((link) => (
                <li key={link.href}>
                  {link.href.startsWith("/") && !/\.[a-z0-9]+$/i.test(link.href) ? (
                    <Link href={link.href}>{link.label}</Link>
                  ) : (
                    <a
                      href={link.href}
                      aria-label={link.ariaLabel}
                      rel={link.external ? "noreferrer" : undefined}
                      target={link.external ? "_blank" : undefined}
                    >
                      {link.icon && <span className="footer-contact-icon">{link.icon}</span>}
                      {link.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </nav>

      <div className="footer-bottom">
        <Link className="footer-brand-link" href={localizedPath(locale, "/")}>
          <BottegaWordmark />
        </Link>
        <div className="footer-legal">
          <span>© 2026 Bottega</span>
          <Link href={localizedPath(locale, "/privacy-policy/")}>{copy.footer.links.privacy}</Link>
          <Link href={localizedPath(locale, "/terms-of-service/")}>{copy.footer.links.terms}</Link>
        </div>
        <div className="footer-preferences">
          <LanguageSwitcher
            locale={locale}
            copy={copy.language}
            logicalPath={logicalPath}
            onSelectLocale={onSelectLocale}
          />
          <ThemeToggle copy={copy.theme} />
        </div>
      </div>
    </footer>
  );
}
