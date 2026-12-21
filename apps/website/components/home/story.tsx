/**
 * [INPUT]: Uses FeatureLink and the localized Locale/FeatureSlug contracts
 * [OUTPUT]: Exports Story with inline description content, FigureCard with fixed and content-sized layouts and optional controls, and Cases (with the ring the Agents table shows on the picked case).
 * [POS]: Layout vocabulary shared by every home section; sections decide the words, figures decide the picture
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { FeatureLink } from "../features/feature-link";
import type { FeatureSlug } from "../features/catalog";
import type { Locale } from "@/lib/i18n/locale";

export function FigureCard({
  position,
  fill = false,
  flow = false,
  children,
  controls,
}: {
  position?: string;
  children: ReactNode;
  controls?: ReactNode;
} & ({ fill?: boolean; flow?: false } | { fill?: never; flow: true })) {
  return (
    <div
      className={flow ? "figure-card figure-card--flow" : "figure-card"}
      data-markdown-ignore="true"
      style={position ? ({ "--wall-pos": position } as React.CSSProperties) : undefined}
    >
      {flow ? (
        children
      ) : (
        <div className={fill ? "figure-fill" : "figure-stage"} aria-hidden="true">
          {children}
        </div>
      )}
      {controls}
    </div>
  );
}

export function Story({
  number,
  eyebrow,
  title,
  body,
  slug,
  locale,
  readMore,
  figureFirst = false,
  headingLevel = "h3",
  children,
  figure,
}: {
  number: string;
  eyebrow: string;
  title: string;
  body: ReactNode;
  /* 没有专页的故事不给出口：宁可少一个链接，也不编一条路由。 */
  slug?: FeatureSlug;
  locale: Locale;
  readMore: string;
  figureFirst?: boolean;
  headingLevel?: "h2" | "h3";
  /* 正文与出口之间的那份案例清单，有就放这里。 */
  children?: ReactNode;
  figure: ReactNode;
}) {
  const Heading = headingLevel;
  const copy = (
    <div className="story-copy">
      <p className="eyebrow eyebrow--num">
        {number} / {eyebrow}
      </p>
      <Heading>{title}</Heading>
      <p>{body}</p>
      {children}
      {slug ? <FeatureLink slug={slug} locale={locale} label={readMore} /> : null}
    </div>
  );
  return (
    <div className={`story${figureFirst ? " story--figure-first" : ""}`}>
      {figureFirst ? figure : copy}
      {figureFirst ? copy : figure}
    </div>
  );
}

/* 图标由调用方画：Base 的视图是描边，App 是彩色方章。 */
type CaseItem = { icon: ReactNode; name: string; description: string };

/* ── 目录即开关 ────────────────────────────────────────────────────
 * 四只 App、四个视图都是一组同辈，摆成方阵读起来是「就这四个」。选中项
 * 驱动旁边那张图；有人点过，轮播就停。 */
export function Cases({
  items,
  active,
  auto,
  onPick,
}: {
  items: readonly CaseItem[];
  active: number;
  auto: boolean;
  onPick: (at: number) => void;
}) {
  return (
    <ul className="cases" data-active={active} data-auto={auto ? "on" : "off"}>
      {items.map((item, at) => (
        <li key={item.name}>
          <button type="button" aria-pressed={at === active} onClick={() => onPick(at)}>
            <span className="cases-head">
              <span className="cases-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.name}</span>
            </span>
            <span className="cases-description">{item.description}</span>
            <span className="cases-ring" aria-hidden="true">
              <span>
                <i />
              </span>
              <span>
                <i />
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
