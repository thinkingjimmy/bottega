/**
 * [INPUT]: Uses localized SiteCatalog copy, one Locale and localizedPath, next/link, the repository issues URL, Reveal, and the Stroke/D primitives.
 * [OUTPUT]: Exports the localized FaqSection — an Atelier Tactile 2-column split (372px editorial heading rail + native single-open disclosures with soft rounded open-state cards and pricing link).
 * [POS]: Last homepage content section before DownloadSection, aligned on the 1240px editorial axis.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { localizedPath, type Locale, type SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";

export function FaqSection({ locale, catalog }: { locale: Locale; catalog: SiteCatalog }) {
  const copy = catalog.home.faq;

  return (
    <section className="home-section home-section--faq" id="faq" aria-labelledby="faq-title">
      <Reveal>
        <div className="faq-wrap">
          <div className="faq-divider" aria-hidden="true" />
          <div className="faq">
            <div className="faq-intro">
              <h2 className="faq-title" id="faq-title">
                {copy.title}
              </h2>
              <p className="faq-lede">{copy.lede}</p>
              <a className="faq-gh-link" href={`${REPO}/issues`} rel="noreferrer" target="_blank">
                <span>{copy.issues}</span>
                <Stroke d={D.arrowUpRight} size={13} width={2} />
              </a>
            </div>

            {/* 原生 details + 同名互斥组：零脚本即可单开合、键盘与读屏天然可用；第一问默认展开。 */}
            <div className="faq-list">
              {copy.items.map((item, at) => (
                <details
                  className="faq-item"
                  name="bottega-home-faq"
                  key={item.question}
                  open={at === 0}
                >
                  <summary>
                    <span>{item.question}</span>
                    <span className="faq-toggle-icon" aria-hidden="true">
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.85"
                        strokeLinecap="round"
                      >
                        <path d="M5 12h14" />
                        <path className="faq-toggle-v" d="M12 5v14" />
                      </svg>
                    </span>
                  </summary>
                  <p>
                    {item.answer}
                    {"pricingLinkLabel" in item ? (
                      <>
                        {" "}
                        <Link href={localizedPath(locale, "/pricing/")}>
                          {item.pricingLinkLabel}
                        </Link>
                      </>
                    ) : null}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
