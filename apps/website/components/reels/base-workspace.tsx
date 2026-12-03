"use client";

/**
 * [INPUT]: Uses localized DemoData, the shared BaseDonut, Base icons, and a parent-controlled active view
 * [OUTPUT]: Exports BaseWorkspace, the Base view bar and its table, chart, gallery, and map projections of one ledger
 * [POS]: The Base panel of the Docs & data story; the caller supplies the window and picks the view
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DemoData } from "@/lib/agents";
import { BaseDonut } from "../base-charts";
import { D, Stroke, glyph } from "../icons";

/* 十六行。画框跟着文栏长高，行数得跟上——留一片空白比留一行残行
   更像「没加载完」。汇总条 margin-top: auto 钉在底边，多几行不会把它挤走。 */
const NOTE_W = [
  "62%",
  "38%",
  "48%",
  "30%",
  "56%",
  "44%",
  "34%",
  "52%",
  "40%",
  "58%",
  "36%",
  "46%",
  "42%",
  "50%",
  "33%",
  "60%",
];

const amountOf = (value: string) => Number(value.replace(/,/g, ""));

export function BaseWorkspace({ active, demo }: { active: number; demo: DemoData }) {
  const rows = demo.ledgerLong.slice(0, 16);
  const { chrome } = demo.copy;
  /* 前五笔按金额真实排序，条长按最大那笔归一——排出来跟表里对不上的榜，
     这张卡就成了装饰。 */
  const top = [...demo.ledgerLong]
    .sort((left, right) => amountOf(right.amount) - amountOf(left.amount))
    .slice(0, 5);
  const peak = amountOf(top[0].amount);
  const tone = new Map(demo.categoryShare.map((slice) => [slice.label, slice.tone]));
  return (
    <div className="vw" data-active={active}>
      <div className="vw-work">
        <div className="vw-bar">
          <div className="vw-tabs">
            {demo.baseViews.map((view) => (
              <span className="vw-tab" key={view.name}>
                <i />
                <Stroke d={glyph(view.icon)} size={12} width={1.8} />
                {view.tab}
              </span>
            ))}
            <span className="vw-icon">
              <Stroke d={D.plus} size={14} width={1.8} />
            </span>
          </div>
          <div className="vw-act">
            {(["funnel", "columns3", "sortAsc", "moreHorizontal"] as const).map((name) => (
              <span className="vw-icon" key={name}>
                <Stroke d={D[name]} size={14} width={1.8} />
              </span>
            ))}
          </div>
        </div>

        <div className="vw-stage">
          {/* 明细：汇总条钉在底边——一句话进来，一个总数出去。 */}
          <div className="vw-pane">
            <div className="vw-head">
              <span className="k-num" />
              <span className="k-date">{chrome.date}</span>
              <span className="k-amt">{chrome.amount}</span>
              <span className="k-cat">{chrome.category}</span>
              <span className="k-note">{chrome.note}</span>
              <span className="k-plus">
                <Stroke d={D.plus} size={14} width={1.8} />
              </span>
            </div>
            {rows.map((row, at) => (
              <div className="vw-row" key={row.date}>
                <span className="k-num">{at + 1}</span>
                <span className="k-date">{row.date}</span>
                <span className="k-amt">{row.amount}</span>
                <span className="k-cat">
                  {row.category}
                  <Stroke d={D.chevronDown} size={12} width={1.8} />
                </span>
                <span className="k-note">
                  <i className="sk-static" style={{ width: NOTE_W[at] }} />
                </span>
                <span className="k-plus" />
              </div>
            ))}
            <div className="vw-foot">
              <span className="k-num" />
              <span className="k-date" />
              <span className="k-amt">
                <span className="lbl">{chrome.sum}</span>
                {demo.ledgerLongSum}
              </span>
            </div>
          </div>

          {/* 分析：产品的 chart 视图是一张按列打包的卡片栅格（见 base-ui/charts/chart-pack），
                两张半宽 + 一张通栏正好铺满一屏——画框跟着文栏长高之后，两张
                卡下面留一片空白，读起来是「还没加载完」。 */}
          <div className="vw-pane">
            <div className="vw-charts">
              <div className="ch">
                <div className="ch-h">{demo.copy.ledger.categoryShare}</div>
                <div className="ch-b">
                  <BaseDonut slices={demo.categoryShare} />
                  <div className="ch-lg">
                    {demo.categoryShare.map((slice) => (
                      <span key={slice.label}>
                        <i style={{ background: slice.tone }} />
                        {slice.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="ch">
                <div className="ch-h">{demo.copy.ledger.dailySpend}</div>
                <div className="ch-b">
                  <div className="ch-bars">
                    {demo.dailySpend.map((height, at) => (
                      // eslint-disable-next-line react/no-array-index-key
                      <i key={at} style={{ height: `${Math.round(height * 100)}%` }} />
                    ))}
                  </div>
                </div>
              </div>
              <div className="ch ch--wide">
                <div className="ch-h">{demo.copy.ledger.topExpenses}</div>
                <div className="ch-b ch-b--rows">
                  {top.map((row) => (
                    <div className="ch-row" key={row.date}>
                      <span className="ch-row-label">{row.note}</span>
                      <span className="ch-row-track">
                        <i
                          style={{
                            width: `${Math.round((amountOf(row.amount) / peak) * 100)}%`,
                            background: tone.get(row.category),
                          }}
                        />
                      </span>
                      <span className="ch-row-value">{row.amount}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 票据：附件列变成缩略图，金额即图注。 */}
          <div className="vw-pane">
            <div className="vw-gal">
              {rows.map((row) => (
                <div className="gl" key={row.date}>
                  <div className="gl-t" />
                  <span className="gl-c">{row.amount}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 落点：位置列变成图钉。底图画得克制——真机跑的是瓦片，
                仿一张假的街道图，就是替产品许一个它没许的诺。 */}
          <div className="vw-pane">
            <div className="vw-cfg">
              <span>
                {demo.copy.ledger.location}
                <b>
                  {demo.copy.ledger.where}
                  <Stroke d={D.chevronDown} size={11} width={1.8} />
                </b>
              </span>
              <span>
                {demo.copy.ledger.label}
                <b>
                  {chrome.category}
                  <Stroke d={D.chevronDown} size={11} width={1.8} />
                </b>
              </span>
            </div>
            <div className="vw-map">
              <svg
                className="plate"
                viewBox="0 0 725 374"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M0 250 C 150 214, 260 296, 420 258 S 640 200, 725 226 L725 374 L0 374 Z"
                  fill="color-mix(in srgb, #3b82f6 12%, transparent)"
                />
                <g
                  stroke="color-mix(in srgb, var(--app-muted-fg) 24%, transparent)"
                  strokeWidth="2"
                  fill="none"
                >
                  <path d="M90 0 V374 M300 0 V374 M520 0 V374 M0 120 H725 M0 196 H725" />
                </g>
                <g
                  stroke="color-mix(in srgb, var(--app-muted-fg) 14%, transparent)"
                  strokeWidth="1"
                  fill="none"
                >
                  <path d="M180 0 V374 M400 0 V374 M620 0 V374 M0 60 H725 M0 160 H725 M0 310 H725" />
                </g>
              </svg>
              {demo.basePins.map(([x, y]) => (
                <span className="pin" key={`${x}-${y}`} style={{ left: `${x}%`, top: `${y}%` }}>
                  <Stroke d={D.mapPin} size={20} width={1.8} />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
