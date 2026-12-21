"use client";

/**
 * [INPUT]: Uses AllInOneFeatureRecord, localized SiteCatalog and DemoData, DownloadButton, FeatureLink, shared icons, AgentPlansReel, WorkflowStepStage, StageScaler, RemoteBridgePanel, usePlayWhenSeen, and useReducedMotion.
 * [OUTPUT]: Exports AllInOneFeatureArticle rendering the /features/why-all-in-one/ landing page with a left-aligned hero and 8 vertical rows reusing unmodified homepage/blog interactive stages in the exact homepage split ratio.
 * [POS]: Dedicated All-in-one feature page (replacing the legacy Agents feature page) inside FeaturePageView.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { DownloadButton } from "../download";
import { AgentPlansReel } from "../home/remote-agents/agent-plans-reel";
import { RemoteBridgePanel } from "../home/remote-agents/remote-agents-panels";
import {
  StageScaler,
  useReducedMotion,
  WorkflowStepStage,
  type WorkflowStepId,
} from "../home/workflow/workflow-showcase";
import { D, Stroke } from "../icons";
import { usePlayWhenSeen } from "../reels/use-play-when-seen";
import type { AllInOneFeatureRecord } from "./catalog";
import { FeatureLink } from "./feature-link";

const REMOTE_BRIDGE_NATURAL_HEIGHT = 492;

const STEP_SPECS: readonly (
  | { index: "01"; kind: "plans" }
  | { index: "02" | "03" | "04" | "05" | "06" | "07"; kind: "workflow"; stepId: WorkflowStepId }
  | { index: "08"; kind: "remote" }
)[] = [
  { index: "01", kind: "plans" },
  { index: "02", kind: "workflow", stepId: "docs" },
  { index: "03", kind: "workflow", stepId: "canvas" },
  { index: "04", kind: "workflow", stepId: "device" },
  { index: "05", kind: "workflow", stepId: "review" },
  { index: "06", kind: "workflow", stepId: "data" },
  { index: "07", kind: "workflow", stepId: "pr" },
  { index: "08", kind: "remote" },
];

export function AllInOneFeatureArticle({
  feature,
  catalog,
  demo,
  locale,
}: {
  feature: AllInOneFeatureRecord;
  catalog: SiteCatalog;
  demo: DemoData;
  locale: Locale;
}) {
  const article = catalog.features.allInOneArticle;
  const workflowShowcase = catalog.home.workflow.showcase;
  const agentsShowcase = catalog.home.agents.showcase;
  const reducedMotion = useReducedMotion();
  const { frame: remoteFrame, play: remotePlay } = usePlayWhenSeen();

  return (
    <main className="feature-landing aio-landing">
      <section className="feature-hero" aria-labelledby="feature-hero-title">
        <div className="wrap feature-hero-intro">
          <p className="mono eyebrow eyebrow--num">
            {catalog.features.breadcrumb} / {feature.label}
          </p>
          <h1 id="feature-hero-title">
            {feature.titleLines[0]}
            <br />
            {feature.titleLines[1]}
          </h1>
          <p className="feature-hero-deck">{feature.deck}</p>
          <div className="feature-hero-action aio-hero-actions">
            <DownloadButton copy={catalog.download} variant="hero" />
            <Link className="aio-hero-blog" href={localizedPath(locale, "/blog/why-all-in-one/")}>
              <span>{article.blogCta}</span>
              <Stroke d={D.arrowUpRight} size={14} width={1.9} />
            </Link>
          </div>
        </div>
      </section>

      <div className="aio-rows">
        {STEP_SPECS.map((spec, idx) => {
          const step = article.steps[idx];
          const link =
            spec.kind === "workflow" && spec.stepId === "review" ? (
              <FeatureLink slug="review-ui" locale={locale} label={article.reviewUiLink} />
            ) : spec.kind === "workflow" && spec.stepId === "data" ? (
              <FeatureLink slug="base" locale={locale} label={article.baseLink} />
            ) : null;

          const stage =
            spec.kind === "plans" ? (
              <div className="wf-stage ra-stage aio-stage-bleed" data-markdown-ignore="true">
                <div className="ra-handoff-wrap">
                  <AgentPlansReel
                    demo={demo}
                    description={agentsShowcase.plansReelDescription}
                    replayLabel={agentsShowcase.replayPlans}
                    reducedMotion={reducedMotion}
                  />
                </div>
              </div>
            ) : spec.kind === "workflow" ? (
              <WorkflowStepStage
                stepId={spec.stepId}
                copy={workflowShowcase}
                demo={demo}
                locale={locale}
              />
            ) : (
              <div
                className="wf-stage"
                data-markdown-ignore="true"
                ref={remoteFrame}
                role="region"
                aria-label={agentsShowcase.steps.remote.title}
              >
                <StageScaler
                  naturalHeight={REMOTE_BRIDGE_NATURAL_HEIGHT}
                  boxClassName="ra-canvas-box"
                >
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
            );

          return (
            <section className="aio-row" id={`step-${spec.index}`} key={spec.index}>
              <div className="aio-copy">
                <p className="mono aio-index">{spec.index}</p>
                <h2>{step.title}</h2>
                {step.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {step.points.length > 0 ? (
                  <ul className="feature-checks">
                    {step.points.map((point) => (
                      <li key={point}>
                        <Stroke d={D.check} size={14} width={2.2} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {link}
              </div>
              {stage}
            </section>
          );
        })}
      </div>
    </main>
  );
}
