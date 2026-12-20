"use client";

/**
 * [INPUT]: Uses DemoData, Locale, SiteCatalog showcase slices, AgentPlansReel, RemoteBridgePanel, WorkflowShowcase, StageScaler, useReducedMotion, and usePlayWhenSeen.
 * [OUTPUT]: Exports BlogDemoFigure and interactive blog demo figures (BlogAgentPlansDemo, BlogWorkflowDemo, BlogRemoteControlDemo) framed for article prose.
 * [POS]: Client wrapper embedding homepage-grade interactive product demos inside MDX blog articles.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-demos.css";
import type { ReactNode } from "react";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentPlansReel } from "../home/remote-agents/agent-plans-reel";
import { RemoteBridgePanel } from "../home/remote-agents/remote-agents-panels";
import {
  StageScaler,
  useReducedMotion,
  WorkflowShowcase,
} from "../home/workflow/workflow-showcase";
import { usePlayWhenSeen } from "../reels/use-play-when-seen";

export type BlogDemoFigure = "agent-plans" | "workflow" | "remote-control";

const REMOTE_BRIDGE_NATURAL_HEIGHT = 492;

function BlogDemoShell({
  variant,
  caption,
  children,
}: {
  variant: BlogDemoFigure;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <figure className={`blog-demo blog-demo--${variant}`}>
      <div className="blog-demo-frame" data-markdown-ignore="true">
        {children}
      </div>
      {caption ? <figcaption className="blog-demo-caption">{caption}</figcaption> : null}
    </figure>
  );
}

export function BlogAgentPlansDemo({
  demo,
  description,
  replayLabel,
  caption,
}: {
  demo: DemoData;
  description: string;
  replayLabel: string;
  caption?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <BlogDemoShell variant="agent-plans" caption={caption}>
      <div className="blog-demo-agents-stage">
        <AgentPlansReel
          demo={demo}
          description={description}
          replayLabel={replayLabel}
          reducedMotion={reducedMotion}
        />
      </div>
    </BlogDemoShell>
  );
}

export function BlogWorkflowDemo({
  copy,
  demo,
  locale,
  caption,
}: {
  copy: SiteCatalog["home"]["workflow"]["showcase"];
  demo: DemoData;
  locale: Locale;
  caption?: string;
}) {
  return (
    <BlogDemoShell variant="workflow" caption={caption}>
      <WorkflowShowcase copy={copy} demo={demo} locale={locale} layout="stacked" />
    </BlogDemoShell>
  );
}

export function BlogRemoteControlDemo({
  copy,
  demo,
  phoneTime,
  ariaLabel,
  caption,
}: {
  copy: SiteCatalog["home"]["agents"]["showcase"]["bridgePanel"];
  demo: DemoData;
  phoneTime: string;
  ariaLabel: string;
  caption?: string;
}) {
  const { frame, play } = usePlayWhenSeen();
  const reducedMotion = useReducedMotion();

  return (
    <BlogDemoShell variant="remote-control" caption={caption}>
      <div
        className="wf-stage blog-demo-remote-stage"
        ref={frame}
        role="region"
        aria-label={ariaLabel}
      >
        <StageScaler naturalHeight={REMOTE_BRIDGE_NATURAL_HEIGHT} boxClassName="ra-canvas-box">
          <RemoteBridgePanel
            copy={copy}
            demo={demo}
            time={phoneTime}
            play={play}
            reducedMotion={reducedMotion}
            loop
          />
        </StageScaler>
      </div>
    </BlogDemoShell>
  );
}
