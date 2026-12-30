"use client";

/**
 * [INPUT]: Uses React refs/state, localized FAQ section copy, one Locale and localizedPath, next/link, the repository issues URL, Reveal, and the Stroke/D primitives.
 * [OUTPUT]: Exports the localized FaqSection — an Atelier Tactile 2-column split (editorial heading rail with F2 interactive Q&A stacked-card widget + brand-ink curved underline, paired with native single-open disclosures).
 * [POS]: Last homepage content section before DownloadSection, aligned on the 960px editorial axis.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { useRef, useState } from "react";
import { localizedPath, type Locale, type SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { D, Stroke } from "../icons";
import { Reveal } from "../reveal";

function splitHighlight(line: string, phrase: string): [string, string, string] {
  const index = line.indexOf(phrase);
  if (index < 0) return [line, "", ""];
  return [line.slice(0, index), phrase, line.slice(index + phrase.length)];
}

export function FaqSection({ locale, copy }: { locale: Locale; copy: SiteCatalog["home"]["faq"] }) {
  const [flipCount, setFlipCount] = useState(0);
  const detailsRefs = useRef<(HTMLDetailsElement | null)[]>([]);
  const [beforeHl, hl, afterHl] = splitHighlight(copy.title, copy.highlightPhrase);
  const flipped = flipCount % 2 === 1;

  const stepNextQuestion = () => {
    const current = detailsRefs.current.findIndex((node) => node?.open);
    const next = current < 0 ? 0 : (current + 1) % copy.items.length;
    const target = detailsRefs.current[next];
    if (target) target.open = true;
  };

  return (
    <section className="home-section home-section--faq" id="faq" aria-labelledby="faq-title">
      <Reveal>
        <div className="faq-wrap">
          <div className="faq">
            <div className="faq-intro">
              <h2 className="faq-title" id="faq-title">
                {beforeHl ? <span>{beforeHl}</span> : null}
                <span className="faq-tail-keep">
                  {hl ? (
                    <span className="faq-uwrap">
                      <span>{hl}</span>
                      <svg
                        className="faq-ustroke"
                        viewBox="0 0 198 18"
                        fill="none"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 13.8 C 58 5.2, 138 4.8, 196 10.6"
                          stroke="currentColor"
                          strokeWidth="4.4"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  ) : null}
                  {afterHl ? <span>{afterHl}</span> : null}
                  <button
                    type="button"
                    className="faq-qa-btn"
                    data-flipped={flipped ? "true" : undefined}
                    data-markdown-ignore="true"
                    aria-label={copy.widgetLabel}
                    onClick={stepNextQuestion}
                  >
                    <span className="faq-qa-card faq-qa-card--q" aria-hidden="true">
                      <span className="faq-qa-mark">?</span>
                    </span>
                    <span className="faq-qa-card faq-qa-card--a" aria-hidden="true">
                      <svg viewBox="0 0 16 16" fill="none">
                        <path
                          d="M3.5 8.5L6.5 11.5L12.5 4.8"
                          stroke="currentColor"
                          strokeWidth="2.3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </button>
                </span>
              </h2>
              <p className="faq-lede">{copy.lede}</p>
              <a className="faq-gh-link" href={`${REPO}/issues`} rel="noreferrer" target="_blank">
                <span>{copy.issues}</span>
                <Stroke d={D.arrowUpRight} size={13} width={2} />
              </a>
            </div>

            <div className="faq-list">
              {copy.items.map((item, at) => (
                <details
                  className="faq-item"
                  name="bottega-faq"
                  key={item.question}
                  open={at === 0}
                  ref={(node) => {
                    detailsRefs.current[at] = node;
                  }}
                  onToggle={(event) => {
                    if (event.currentTarget.open) setFlipCount((count) => count + 1);
                  }}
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
