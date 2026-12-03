/**
 * [INPUT]: Uses localized SiteCatalog, CompareCatalog, locale and logical path, next/link, next/image, brand mark, language/theme controls, and public release links.
 * [OUTPUT]: Exports SiteFooter with brand intro, Product/Compare/Resources link columns, copyright, and language/theme preferences.
 * [POS]: Shared multi-column architectural footer for all website pages.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import Link from "next/link";
import { COMPARE_SLUGS, getCompareCatalog } from "@/lib/compare";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { REPO, RELEASES_URL } from "@/lib/release";
import { FEATURE_SLUGS } from "./features/catalog";
import { BottegaWordmark } from "./icons";
import { LanguageSwitcher } from "./language-switcher";
import { ThemeToggle } from "./theme";

const COPYRIGHT = "Bottega © 2026. All rights reserved.";

type FooterLink = { label: string; href: string; external?: boolean };

export function SiteFooter({
  locale,
  logicalPath,
  catalog,
}: {
  locale: Locale;
  logicalPath: string;
  catalog: Pick<SiteCatalog, "footer" | "features" | "language" | "theme">;
}) {
  const compare = getCompareCatalog(locale);
  const columns: { heading: string; links: FooterLink[] }[] = [
    {
      heading: catalog.footer.groups.product,
      links: [
        ...FEATURE_SLUGS.map((slug) => ({
          label: catalog.features[slug].label,
          href: localizedPath(locale, `/features/${slug}/`),
        })),
        { label: catalog.footer.links.changelog, href: localizedPath(locale, "/changelog/") },
        { label: catalog.footer.links.download, href: RELEASES_URL, external: true },
      ],
    },
    {
      heading: catalog.footer.groups.compare,
      links: [
        { label: catalog.footer.links.compare, href: localizedPath(locale, "/compare/") },
        ...COMPARE_SLUGS.map((slug) => ({
          label: compare.pages[slug].navLabel,
          href: localizedPath(locale, `/compare/${slug}/`),
        })),
      ],
    },
    {
      heading: catalog.footer.groups.resources,
      links: [
        { label: catalog.footer.links.blog, href: localizedPath(locale, "/blog/") },
        { label: catalog.footer.links.privacy, href: localizedPath(locale, "/privacy-policy/") },
        { label: catalog.footer.links.thanks, href: localizedPath(locale, "/thanks/") },
        { label: catalog.footer.links.docs, href: `${REPO}/tree/main/docs`, external: true },
        { label: catalog.footer.links.github, href: REPO, external: true },
        { label: catalog.footer.links.issues, href: `${REPO}/issues`, external: true },
      ],
    },
  ];

  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div className="footer-brand">
          <div className="footer-brand-top">
            <Link className="footer-brand-link" href={localizedPath(locale, "/")}>
              <Image src="/mark.png" width={28} height={28} alt="" aria-hidden="true" />
              <BottegaWordmark />
            </Link>
            <p className="footer-tagline">{catalog.footer.tagline}</p>
          </div>
          <div className="footer-brand-bottom">
            <div className="footer-preferences">
              <LanguageSwitcher locale={locale} copy={catalog.language} logicalPath={logicalPath} />
              <ThemeToggle copy={catalog.theme} />
            </div>
            <p className="footer-note">{COPYRIGHT}</p>
          </div>
        </div>

        <nav className="footer-columns" aria-label={catalog.footer.navigation}>
          {columns.map((column) => (
            <div className="footer-col" key={column.heading}>
              <p className="mono footer-col-heading">{column.heading}</p>
              <ul className="footer-col-list">
                {column.links.map((link) => (
                  <li key={`${column.heading}:${link.href}`}>
                    {link.href.startsWith("/") ? (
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
