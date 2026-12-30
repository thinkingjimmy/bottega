"use client";

/**
 * [INPUT]: Uses PricingCatalog copy, listPrice, RELEASES_URL, shared icons, ConnectDiagram, LegalText, and server-rendered download/link actions.
 * [OUTPUT]: Exports PricingShowcase coordinating the Atelier Tactile pricing hero, concise 3-column plans ledger, W1 obsidian callout plate, and 3x3 Connect topology.
 * [POS]: Interactive body (sections 1-3) of PricingPageView across all five localized pricing routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type ReactNode } from "react";
import type { PricingCatalog } from "@/lib/pricing";
import { listPrice } from "@/lib/pricing/prices";
import { RELEASES_URL } from "@/lib/release";
import { D, Stroke } from "../icons";
import { LegalText } from "../pages/legal-text";
import { ConnectDiagram, type PlanMode } from "./connect-diagram";

function needsLatinSpaceAfter(text: string): boolean {
  return /[A-Za-z0-9\u00C0-\u024F]$/.test(text);
}

function needsLatinSpaceBefore(text: string): boolean {
  return /^[A-Za-z0-9\u00C0-\u024F]/.test(text);
}

export function PricingShowcase({
  copy,
  downloadAction,
  whyWeChargeHref,
}: {
  copy: PricingCatalog;
  downloadAction: ReactNode;
  whyWeChargeHref: string;
}) {
  const [mode, setMode] = useState<PlanMode>("pro");
  const [zeroPressed, setZeroPressed] = useState(false);

  const toggleMode = () => setMode((prev) => (prev === "pro" ? "basic" : "pro"));
  const { hero } = copy;

  return (
    <>
      <div className="pricing-atelier-sky" aria-hidden="true" />
      <div className="pricing-atelier-dots" aria-hidden="true" />

      {/* 1. Hero Section (Merged T1 + T3, Zero Underlines) */}
      <section className="pricing-hero" id="top" aria-labelledby="pricing-hero-title">
        <h1 id="pricing-hero-title" className="pricing-hero-title">
          <span className="pricing-title-line">
            <span>{hero.line1Before}</span>
            {needsLatinSpaceAfter(hero.line1Before) ? " " : null}
            <button
              type="button"
              className="pricing-zero-keycap"
              data-pressed={zeroPressed ? "true" : undefined}
              data-markdown-ignore="true"
              aria-label={hero.zeroKeyLabel}
              aria-pressed={zeroPressed}
              onClick={() => setZeroPressed((pressed) => !pressed)}
            >
              <span aria-hidden="true">{listPrice("free")}</span>
            </button>
            {needsLatinSpaceBefore(hero.line1After) ? " " : null}
            <span>{hero.line1After}</span>
          </span>

          <span className="pricing-title-line pricing-title-line--second">
            <span>{hero.line2Before}</span>
            {needsLatinSpaceAfter(hero.line2Before) ? " " : null}
            <button
              type="button"
              className="pricing-duo-btn"
              data-mode={mode}
              data-markdown-ignore="true"
              aria-label={hero.duoButtonLabel}
              aria-pressed={mode === "pro"}
              onClick={toggleMode}
            >
              <span className="pricing-duo-mac" aria-hidden="true">
                <span className="pricing-duo-mac-head">
                  <i className="pricing-duo-dot pricing-duo-dot--red" />
                  <i className="pricing-duo-dot pricing-duo-dot--amber" />
                  <i className="pricing-duo-dot pricing-duo-dot--green" />
                </span>
                <span className="pricing-duo-mac-body">
                  <span className="pricing-duo-mac-sidebar">
                    <i className="pricing-duo-bar pricing-duo-bar--cobalt" />
                    <i className="pricing-duo-bar" />
                    <i className="pricing-duo-bar pricing-duo-bar--short" />
                  </span>
                  <span className="pricing-duo-mac-canvas">
                    <i className="pricing-duo-bar pricing-duo-bar--strong" />
                    <i className="pricing-duo-bar pricing-duo-bar--emerald" />
                  </span>
                </span>
              </span>
              <span className="pricing-duo-phone" aria-hidden="true">
                <span className="pricing-duo-phone-screen">
                  <i className="pricing-duo-phone-notch" />
                  <span className="pricing-duo-phone-pulse">
                    <i />
                  </span>
                  <i className="pricing-duo-phone-bar" />
                </span>
              </span>
            </button>
            {needsLatinSpaceBefore(hero.line2After) ? " " : null}
            <span>{hero.line2After}</span>
          </span>
        </h1>

        <p className="pricing-hero-description">{hero.description}</p>

        <div className="pricing-hero-actions">{downloadAction}</div>

        <p className="pricing-hero-note">
          <span className="pricing-note-dot" aria-hidden="true" />
          <span>{hero.note}</span>
        </p>
      </section>

      {/* 2. Concise Plans Ledger + W1 Obsidian Manifesto Plate */}
      <section className="pricing-plans-band" id="plans" aria-label={copy.metaTitle}>
        <div className="pricing-plans-grid">
          {copy.plans.map((plan) => {
            const isPaid = plan.id === "basic" || plan.id === "pro";
            const isSelected = isPaid && plan.id === mode;
            const ctaKind = isSelected ? "primary" : "secondary";

            return (
              <article
                key={plan.id}
                className={`pricing-plan-card pricing-plan-card--${plan.id}${isSelected ? " is-selected" : ""}`}
                onClick={isPaid ? () => setMode(plan.id as PlanMode) : undefined}
              >
                <div className="pricing-plan-body">
                  <div className="pricing-plan-head">
                    <h2>{plan.name}</h2>
                    <p className="pricing-plan-summary">{plan.summary}</p>
                  </div>

                  <div className="pricing-plan-price">
                    <span className="pricing-plan-amount">{listPrice(plan.id)}</span>
                    <span className="pricing-plan-unit">{plan.unit}</span>
                  </div>

                  <ul className="pricing-plan-features">
                    {plan.features.map((feature) => (
                      <li
                        key={feature.text}
                        className={`pricing-plan-feature pricing-plan-feature--${feature.kind}`}
                      >
                        <span className="pricing-plan-check" aria-hidden="true">
                          {feature.kind === "excluded" ? (
                            <svg
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            >
                              <path d="M5 12h14" />
                            </svg>
                          ) : (
                            <Stroke d={D.check} size={16} width={2.3} />
                          )}
                        </span>
                        <span>
                          <LegalText text={feature.text} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pricing-plan-foot">
                  <a
                    className={`pricing-plan-cta pricing-plan-cta--${ctaKind}`}
                    href={RELEASES_URL}
                    rel="noreferrer"
                    target="_blank"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {plan.cta}
                  </a>
                </div>
              </article>
            );
          })}
        </div>

        {/* W1 · Obsidian Atelier Manifesto Plate */}
        <div className="pricing-why-plate">
          <div className="pricing-why-copy">
            <h3>{copy.whyWeCharge.lead}</h3>
            <p>{copy.whyWeCharge.body}</p>
          </div>
          <a className="pricing-why-cta" href={whyWeChargeHref}>
            <span>{copy.whyWeCharge.cta}</span>
            <Stroke d={D.arrowRight} size={14} width={2} />
          </a>
        </div>
      </section>

      {/* 3. Symmetrical 3×3 Bottega Connect Topology */}
      <ConnectDiagram copy={copy.connect} mode={mode} onModeChange={setMode} />
    </>
  );
}
