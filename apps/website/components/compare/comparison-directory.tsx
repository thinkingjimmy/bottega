"use client";

/**
 * [INPUT]: Localized overview copy and the four product links with their summaries.
 * [OUTPUT]: A product directory with a title icon that follows focus, hover and taps.
 * [POS]: Interactive content of the comparison overview.
 * [PROTOCOL]: Update this header when making changes.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { CompareCatalog, ComparePageEntry, CompareSlug } from "@/lib/compare";
import { D, Stroke } from "../icons";
import { ProductIcon } from "./product-icon";

type DirectoryItem = Pick<
  ComparePageEntry,
  "competitor" | "cardSummary" | "shortSummary" | "title"
> & {
  slug: CompareSlug;
  href: string;
};

export function ComparisonDirectory({
  hub,
  items,
  action,
}: {
  hub: CompareCatalog["hub"];
  items: DirectoryItem[];
  action?: ReactNode;
}) {
  const [selected, setSelected] = useState(0);
  const current = items[selected];
  const label = `${hub.nextComparison} · ${current.competitor}`;

  return (
    <>
      <header className="compare-intro">
        <h1>
          {hub.title}
          <button
            className="compare-pair"
            type="button"
            aria-label={label}
            title={label}
            onClick={() => setSelected((index) => (index + 1) % items.length)}
          >
            <ProductIcon product="bottega" />
            <ProductIcon product={current.slug} />
          </button>
        </h1>
        <p>{hub.introduction}</p>
        {action ? <div className="hero-actions">{action}</div> : null}
      </header>
      <nav className="compare-directory" aria-label={hub.readComparison}>
        {items.map((item, index) => (
          <Link
            key={item.slug}
            className="compare-product"
            href={item.href}
            aria-label={`${hub.readComparison} · ${item.title}`}
            onMouseEnter={() => setSelected(index)}
            onFocus={() => setSelected(index)}
          >
            <ProductIcon product={item.slug} />
            <h2>{item.competitor}</h2>
            <p className="compare-summary">{item.cardSummary}</p>
            <p className="compare-brief">{item.shortSummary}</p>
            <span className="compare-arrow">
              <Stroke d={D.arrowRight} size={20} width={1.8} />
            </span>
          </Link>
        ))}
      </nav>
    </>
  );
}
