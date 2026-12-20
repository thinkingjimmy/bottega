"use client";

/**
 * [INPUT]: Uses RemoteControlFeatureRecord, localized SiteCatalog and DemoData, DownloadButton, RemoteBridgePanel, WorkflowStepWindow, RelayFlowPanel, StageScaler, usePlayWhenSeen, useReducedMotion, next/image, next/link, and shared icons.
 * [OUTPUT]: Exports RemoteControlFeatureArticle rendering the /features/remote-control/ landing page with four homepage-matched visual rows and a /pricing/-style open editorial FAQ.
 * [POS]: Dedicated Remote Control feature landing page inside FeaturePageView across all five website locales.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { DownloadButton } from "../download";
import { RemoteBridgePanel } from "../home/remote-agents/remote-agents-panels";
import { RelayFlowPanel } from "../home/trust/trust-showcase";
import {
  StageScaler,
  useReducedMotion,
  WorkflowStepWindow,
} from "../home/workflow/workflow-showcase";
import { D, Stroke } from "../icons";
import { usePlayWhenSeen } from "../reels/use-play-when-seen";
import type { RemoteControlFeatureRecord } from "./catalog";

const SYNC_STAGE_NATURAL_HEIGHT = 492;
const CANVAS_TITLE = "Weekend Atlas";
const DEVICE_TITLE = "iPhone 18 Pro";

type RemoteFaqGroupId = SiteCatalog["features"]["remote-control"]["faq"]["groups"][number]["id"];
type RemoteFaqFilterId = "all" | RemoteFaqGroupId;

function SyncConduit() {
  return (
    <div className="rc-sync-link" aria-hidden="true">
      <svg className="rc-sync-arrow" viewBox="0 0 38 24" fill="none">
        <line
          x1="3"
          y1="8"
          x2="32"
          y2="8"
          className="rc-sync-line rc-sync-line--fwd"
          strokeWidth="1.6"
          strokeDasharray="3 3"
        />
        <polyline
          points="29 5 33 8 29 11"
          className="rc-sync-line rc-sync-line--fwd"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="35"
          y1="16"
          x2="6"
          y2="16"
          className="rc-sync-line rc-sync-line--ret"
          strokeWidth="1.6"
          strokeDasharray="3 3"
        />
        <polyline
          points="9 13 5 16 9 19"
          className="rc-sync-line rc-sync-line--ret"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function MobileCanvasPhone({ subtitle }: { subtitle: string }) {
  return (
    <div className="rc-phone">
      <div className="rc-phone-screen">
        <div className="rc-mob-head">
          <span className="rc-mob-circle">
            <Stroke d={D.chevronLeft} size={13} width={2.1} />
          </span>
          <div className="rc-mob-titles">
            <span className="rc-mob-title">{CANVAS_TITLE}</span>
            <span className="rc-mob-sub">{subtitle}</span>
          </div>
          <span className="rc-mob-circle">
            <Stroke d={D.play} size={11.5} width={1.9} />
          </span>
        </div>

        <div className="rc-mob-canvas">
          <figure className="rc-mob-board">
            <figcaption>Saved</figcaption>
            <Image src="/app-screens/saved.webp" width={402} height={874} alt="" />
          </figure>

          <div className="rc-mob-switcher">
            <span>Explore</span>
            <span>Trail</span>
            <span className="is-active">Saved</span>
          </div>
        </div>

        <div className="rc-mob-home-bar">
          <span className="rc-mob-home-pill" />
        </div>
      </div>
    </div>
  );
}

function MobileDevicePhone() {
  return (
    <div className="rc-phone">
      <div className="rc-phone-screen rc-phone-screen--device">
        <div className="rc-mob-device-top">
          <div className="rc-mob-glass-bar">
            <span className="rc-mob-close">
              <Stroke d={D.x} size={10.5} width={2.1} />
            </span>
            <span className="rc-mob-device-label">
              <span className="rc-mob-live-dot" />
              <span>{DEVICE_TITLE}</span>
            </span>
            <span className="rc-mob-more">
              <Stroke d={D.moreHorizontal} size={12} width={1.9} />
            </span>
          </div>
        </div>

        <div className="rc-mob-device-body">
          <div className="rc-mob-stream">
            <Image src="/app-screens/trail.webp" width={402} height={874} alt="" />
          </div>

          <div className="rc-mob-rail">
            <span className="rc-mob-rail-btn">
              <Stroke d={D.house} size={12.5} width={1.8} />
            </span>
            <span className="rc-mob-rail-btn">
              <Stroke d={D.layers} size={12.5} width={1.8} />
            </span>
            <span className="rc-mob-rail-btn">
              <Stroke d={D.rotateDevice} size={12.5} width={1.8} />
            </span>
            <span className="rc-mob-rail-sep" />
            <span className="rc-mob-rail-btn is-on">
              <Stroke d={D.refreshCw} size={12.5} width={1.8} />
            </span>
          </div>
        </div>

        <div className="rc-mob-home-bar rc-mob-home-bar--device">
          <span className="rc-mob-home-pill" />
        </div>
      </div>
    </div>
  );
}

export function RemoteControlFeatureArticle({
  feature,
  catalog,
  demo,
  locale,
}: {
  feature: RemoteControlFeatureRecord;
  catalog: SiteCatalog;
  demo: DemoData;
  locale: Locale;
}) {
  const copy = catalog.features["remote-control"];
  const workflowShowcase = catalog.home.workflow.showcase;
  const agentsShowcase = catalog.home.agents.showcase;
  const relayCopy = catalog.home.trust.showcase.relayPanel;
  const reducedMotion = useReducedMotion();
  const { frame: remoteFrame, play: remotePlay } = usePlayWhenSeen();
  const [faqFilter, setFaqFilter] = useState<RemoteFaqFilterId>("all");

  const totalFaqCount = copy.faq.groups.reduce((sum, group) => sum + group.items.length, 0);
  const visibleFaqGroups =
    faqFilter === "all"
      ? copy.faq.groups
      : copy.faq.groups.filter((group) => group.id === faqFilter);

  return (
    <main className="feature-landing rc-landing">
      <section className="feature-hero" aria-labelledby="feature-hero-title">
        <div className="wrap feature-hero-intro">
          <p className="mono eyebrow eyebrow--num">
            {catalog.features.breadcrumb} / {feature.label}
          </p>
          <h1 id="feature-hero-title">{feature.title}</h1>
          <p className="feature-hero-deck">{feature.deck}</p>
          <div className="feature-hero-action">
            <DownloadButton copy={catalog.download} variant="hero" />
          </div>
        </div>
      </section>

      <div className="aio-rows">
        {/* Row 1: Reuses homepage RemoteBridgePanel directly */}
        <section className="aio-row" id="remote-bridge">
          <div className="aio-copy rc-copy">
            <h2>{copy.rows.bridge.title}</h2>
            <p>{copy.rows.bridge.body}</p>
          </div>
          <div
            className="wf-stage"
            data-markdown-ignore="true"
            ref={remoteFrame}
            role="region"
            aria-label={copy.rows.bridge.title}
          >
            <StageScaler naturalHeight={SYNC_STAGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
              <RemoteBridgePanel
                copy={agentsShowcase.bridgePanel}
                demo={demo}
                time={catalog.home.hero.phoneTime}
                play={remotePlay}
                reducedMotion={reducedMotion}
                loop
              />
            </StageScaler>
          </div>
        </section>

        {/* Row 2: PC CanvasPanel (homepage WorkflowWindow) synced with Mobile-Adapted Canvas */}
        <section className="aio-row" id="remote-canvas">
          <div className="aio-copy rc-copy">
            <h2>{copy.rows.canvas.title}</h2>
            <p>{copy.rows.canvas.body}</p>
          </div>
          <div className="wf-stage" role="region" aria-label={copy.rows.canvas.title}>
            <StageScaler naturalHeight={SYNC_STAGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
              <div className="rc-sync-stage" aria-hidden="true">
                <WorkflowStepWindow
                  stepId="canvas"
                  copy={workflowShowcase}
                  demo={demo}
                  locale={locale}
                  minimalCanvas
                  windowClassName="rc-sync-win"
                />
                <SyncConduit />
                <MobileCanvasPhone subtitle={copy.rows.canvas.mobileSubtitle} />
              </div>
            </StageScaler>
          </div>
        </section>

        {/* Row 3: PC DevicePanel (homepage WorkflowWindow) synced with Mobile-Adapted Device */}
        <section className="aio-row" id="remote-device">
          <div className="aio-copy rc-copy">
            <h2>{copy.rows.device.title}</h2>
            <p>{copy.rows.device.body}</p>
          </div>
          <div className="wf-stage" role="region" aria-label={copy.rows.device.title}>
            <StageScaler naturalHeight={SYNC_STAGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
              <div className="rc-sync-stage" aria-hidden="true">
                <WorkflowStepWindow
                  stepId="device"
                  copy={workflowShowcase}
                  demo={demo}
                  locale={locale}
                  windowClassName="rc-sync-win"
                />
                <SyncConduit />
                <MobileDevicePhone />
              </div>
            </StageScaler>
          </div>
        </section>

        {/* Row 4: Reuses homepage TrustShowcase RelayFlowPanel directly */}
        <section className="aio-row" id="remote-relay">
          <div className="aio-copy rc-copy">
            <h2>{copy.rows.relay.title}</h2>
            <p>{copy.rows.relay.body}</p>
          </div>
          <div className="wf-stage trust-stage" role="region" aria-label={copy.rows.relay.title}>
            <div className="trust-panel" data-active aria-hidden="true">
              <RelayFlowPanel copy={relayCopy} />
            </div>
          </div>
        </section>
      </div>

      {/* Section 5: Open 2-column FAQ matching /pricing/ PricingFaq verbatim */}
      <section className="pricing-faq" id="faq" aria-labelledby="rc-faq-title">
        <div className="pricing-faq-head">
          <div className="pricing-faq-intro">
            <h2 id="rc-faq-title">{copy.faq.title}</h2>
            <p>{copy.faq.subtitle}</p>
          </div>

          <div className="pricing-segmented" role="group" aria-label={copy.faq.filterLabel}>
            <button
              type="button"
              aria-pressed={faqFilter === "all"}
              className={
                faqFilter === "all" ? "pricing-segmented-btn is-active" : "pricing-segmented-btn"
              }
              onClick={() => setFaqFilter("all")}
            >
              {`${copy.faq.allTab} (${totalFaqCount})`}
            </button>
            {copy.faq.groups.map((group) => (
              <button
                type="button"
                key={group.id}
                aria-pressed={faqFilter === group.id}
                className={
                  faqFilter === group.id
                    ? "pricing-segmented-btn is-active"
                    : "pricing-segmented-btn"
                }
                onClick={() => setFaqFilter(group.id)}
              >
                {`${group.title} (${group.items.length})`}
              </button>
            ))}
          </div>
        </div>

        <div className="pricing-faq-groups">
          {visibleFaqGroups.map((group) => (
            <div className="pricing-faq-group" key={group.id}>
              <h3>{group.title}</h3>
              <div className="pricing-faq-grid">
                {group.items.map((item) => (
                  <article className="pricing-faq-entry" key={item.question}>
                    <h4>{item.question}</h4>
                    <p>{item.answer}</p>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="pricing-contact-strip">
          <div className="pricing-contact-copy">
            <h3>{copy.faq.contactTitle}</h3>
            <p>{copy.faq.contactDescription}</p>
          </div>
          <Link className="pricing-contact-cta" href={localizedPath(locale, "/pricing/")}>
            {copy.faq.contactCta}
          </Link>
        </div>
      </section>
    </main>
  );
}
