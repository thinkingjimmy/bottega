"use client";

/**
 * [INPUT]: Dynamically imports interactive blog demo figures inside a Client Component boundary with SSR preserved.
 * [OUTPUT]: Exports LazyBlogAgentPlansDemo, LazyBlogWorkflowDemo, and LazyBlogRemoteControlDemo so text-only articles stay free of showcase JS/CSS.
 * [POS]: Client lazy boundary consumed by lib/blog/mdx.tsx only when an article renders <BlogDemo>.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";

export const LazyBlogAgentPlansDemo = dynamic(() =>
  import("./blog-demos").then((mod) => mod.BlogAgentPlansDemo),
);

export const LazyBlogWorkflowDemo = dynamic(() =>
  import("./blog-demos").then((mod) => mod.BlogWorkflowDemo),
);

export const LazyBlogRemoteControlDemo = dynamic(() =>
  import("./blog-demos").then((mod) => mod.BlogRemoteControlDemo),
);
