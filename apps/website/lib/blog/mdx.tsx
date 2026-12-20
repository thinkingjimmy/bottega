/**
 * [INPUT]: Uses @mdx-js/mdx, remark-gfm, React's production JSX runtime, localized SiteCatalog/DemoData, and dynamically loaded interactive blog demo figures.
 * [OUTPUT]: Exports MdxContent server component with automatic h2 section anchors, safe links, responsive tables, Callout, and BlogDemo.
 * [POS]: Build-time MDX compiler/renderer for static blog articles.
 * [PROTOCOL]: Update this header when making changes.
 */

import { evaluate } from "@mdx-js/mdx";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import * as runtime from "react/jsx-runtime";
import remarkGfm from "remark-gfm";
import {
  LazyBlogAgentPlansDemo,
  LazyBlogRemoteControlDemo,
  LazyBlogWorkflowDemo,
} from "@/components/blog/blog-demo-lazy";
import type { BlogDemoFigure } from "@/components/blog/blog-demos";
import type { DemoData } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";

function Callout({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className="blog-callout">
      {title ? <p className="mono blog-callout-title">{title}</p> : null}
      <div className="blog-callout-body">{children}</div>
    </aside>
  );
}

export async function MdxContent({
  source,
  locale,
  catalog,
  demo,
}: {
  source: string;
  locale: Locale;
  catalog: SiteCatalog;
  demo: DemoData;
}) {
  const { default: Content } = await evaluate(source, {
    ...runtime,
    remarkPlugins: [remarkGfm],
    development: false,
  });

  function BlogDemo({ figure, caption }: { figure: BlogDemoFigure; caption?: string }) {
    if (figure === "agent-plans") {
      return (
        <LazyBlogAgentPlansDemo
          demo={demo}
          description={catalog.home.agents.showcase.plansReelDescription}
          replayLabel={catalog.home.agents.showcase.replayPlans}
          caption={caption}
        />
      );
    }
    if (figure === "workflow") {
      return (
        <LazyBlogWorkflowDemo
          copy={catalog.home.workflow.showcase}
          demo={demo}
          locale={locale}
          caption={caption}
        />
      );
    }
    return (
      <LazyBlogRemoteControlDemo
        copy={catalog.home.agents.showcase.bridgePanel}
        demo={demo}
        phoneTime={catalog.home.hero.phoneTime}
        ariaLabel={catalog.home.agents.showcase.steps.remote.title}
        caption={caption}
      />
    );
  }

  let headingIndex = 0;
  const components = {
    Callout,
    BlogDemo,
    h2: ({ children, ...props }: ComponentPropsWithoutRef<"h2">) => {
      headingIndex += 1;
      return (
        <h2 id={`section-${headingIndex}`} {...props}>
          {children}
        </h2>
      );
    },
    a: ({ href = "", children, ...props }: ComponentPropsWithoutRef<"a">) => {
      const external = /^https?:\/\//.test(href);
      return (
        <a
          href={href}
          rel={external ? "noreferrer" : undefined}
          target={external ? "_blank" : undefined}
          {...props}
        >
          {children}
        </a>
      );
    },
    table: ({ children, ...props }: ComponentPropsWithoutRef<"table">) => (
      <div className="blog-table-wrap">
        <table {...props}>{children}</table>
      </div>
    ),
  };

  return (
    <div className="blog-mdx">
      <Content components={components} />
    </div>
  );
}
