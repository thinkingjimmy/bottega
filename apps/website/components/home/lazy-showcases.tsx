"use client";

/**
 * [INPUT]: Dynamically imports below-the-fold homepage interactive showcases inside a Client Component boundary with SSR preserved.
 * [OUTPUT]: Exports LazyWorkflowAtelierShowcase, LazyWorkflowShowcase, LazyRemoteAgentsBento, LazyRemoteAgentsShowcase, and LazyTrustShowcase as code-split client chunks while keeping server-rendered HTML intact.
 * [POS]: Client lazy boundary used by WorkflowSection, AgentsSection, and TrustSection on the homepage.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";

export const LazyWorkflowAtelierShowcase = dynamic(() =>
  import("./workflow/workflow-atelier").then((mod) => mod.WorkflowAtelierShowcase),
);

export const LazyWorkflowShowcase = dynamic(() =>
  import("./workflow/workflow-showcase").then((mod) => mod.WorkflowShowcase),
);

export const LazyRemoteAgentsBento = dynamic(() =>
  import("./remote-agents/remote-agents-bento").then((mod) => mod.RemoteAgentsBento),
);

export const LazyRemoteAgentsShowcase = dynamic(() =>
  import("./remote-agents/remote-agents-showcase").then((mod) => mod.RemoteAgentsShowcase),
);

export const LazyTrustShowcase = dynamic(() =>
  import("./trust/trust-showcase").then((mod) => mod.TrustShowcase),
);
