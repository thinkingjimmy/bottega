"use client";

/**
 * [INPUT]: Dynamically imports below-the-fold homepage interactive showcases inside a Client Component boundary with SSR preserved.
 * [OUTPUT]: Exports LazyWorkflowAtelierShowcase and LazyRemoteAgentsBento as code-split client chunks while keeping server-rendered HTML intact.
 * [POS]: Client lazy boundary used by WorkflowSection and AgentsSection on the homepage.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";

export const LazyWorkflowAtelierShowcase = dynamic(() =>
  import("./workflow/workflow-atelier").then((mod) => mod.WorkflowAtelierShowcase),
);

export const LazyRemoteAgentsBento = dynamic(() =>
  import("./remote-agents/remote-agents-bento").then((mod) => mod.RemoteAgentsBento),
);
