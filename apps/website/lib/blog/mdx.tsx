/**
 * [INPUT]: Uses @mdx-js/mdx, remark-gfm, and React's production JSX runtime.
 * [OUTPUT]: Exports MdxContent server component with automatic h2 section anchors, safe links, responsive tables, and Callout.
 * [POS]: Build-time MDX compiler/renderer for static blog articles.
 * [PROTOCOL]: Update this header when making changes.
 */

import { evaluate } from "@mdx-js/mdx";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import * as runtime from "react/jsx-runtime";
import remarkGfm from "remark-gfm";

function Callout({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className="blog-callout">
      {title ? <p className="mono blog-callout-title">{title}</p> : null}
      <div className="blog-callout-body">{children}</div>
    </aside>
  );
}

export async function MdxContent({ source }: { source: string }) {
  const { default: Content } = await evaluate(source, {
    ...runtime,
    remarkPlugins: [remarkGfm],
    development: false,
  });

  let headingIndex = 0;
  const components = {
    Callout,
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
