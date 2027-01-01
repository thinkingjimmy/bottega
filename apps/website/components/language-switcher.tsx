"use client";

/**
 * [INPUT]: Uses current locale/copy, shared language navigation, locale paths, optional in-place locale callback, and Disclosure
 * [OUTPUT]: Exports the footer's globe trigger and language menu.
 * [POS]: Footer control for route-preserving or in-place locale switching.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";
import { LANGUAGE_OPTIONS, languageMark, localizedPath, type Locale } from "@/lib/i18n/locale";
import { languageLinkClick } from "@/lib/i18n/language-navigation";
import { Disclosure } from "./disclosure";
import { D, Stroke } from "./icons";

export function LanguageSwitcher({
  locale,
  copy,
  logicalPath,
  onSelectLocale,
}: {
  locale: Locale;
  copy: SiteCatalog["language"];
  logicalPath: string;
  onSelectLocale?: (locale: Locale) => void;
}) {
  return (
    <Disclosure className="language-menu">
      <summary className="language-trigger" aria-label={copy.label} title={copy.label}>
        <Stroke d={D.globe} size={16} width={1.7} />
        <span aria-hidden="true">{languageMark(locale)}</span>
        <Stroke d={D.chevronDown} size={12} width={1.8} />
      </summary>
      <div className="language-panel">
        <ul>
          {LANGUAGE_OPTIONS.map((option) => {
            const selected = locale === option.value;
            const href = localizedPath(option.value, logicalPath);
            return (
              <li key={option.value}>
                <a
                  href={href}
                  hrefLang={option.value}
                  aria-current={selected ? "true" : undefined}
                  onClick={languageLinkClick(logicalPath, option.value, onSelectLocale)}
                >
                  <span className="language-mark" aria-hidden="true">
                    {languageMark(option.value)}
                  </span>
                  <span>{option.label}</span>
                  <span className="language-check" aria-hidden="true">
                    {selected ? <Stroke d={D.check} size={17} width={2} /> : null}
                  </span>
                  {selected ? <span className="sr-only">{copy.selected}</span> : null}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </Disclosure>
  );
}
