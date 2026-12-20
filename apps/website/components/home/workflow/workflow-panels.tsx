"use client";

/**
 * [INPUT]: Uses next/image, localized SiteCatalog showcase copy, and shared icons.
 * [OUTPUT]: Exports WorkflowDocsPanel, WorkflowReviewPanel, WorkflowDataStack, WorkflowPrCard, and WorkflowPrPanel for the homepage workflow showcase.
 * [POS]: Right-stage product panels and inline PR card paired with WorkflowShowcase in components/home/workflow/workflow-showcase.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../../icons";

type ShowcaseCopy = SiteCatalog["home"]["workflow"]["showcase"];

/* Demo product content uses English screen labels like the app captures themselves. */
const SCREEN_NAMES = { explore: "Explore", trail: "Trail", saved: "Saved" } as const;

const DATA_ROW_TONES = ["ok", "info", "ok", "ok", "warn"] as const;
const DATA_ROW_AGENTS = ["Claude", "Codex", "Claude", "Claude", "Kimi"] as const;
const TREND_BARS = [35, 50, 45, 68, 75, 88, 100] as const;

const SHEET_ROWS = [
  { trail: "Pine Ridge", tiles: "42", size: "14.2 MB", warn: false },
  { trail: "Cedar Loop", tiles: "28", size: "9.4 MB", warn: false },
  { trail: "Summit Pass", tiles: "61", size: "32.8 MB", warn: true },
] as const;

export function WorkflowDocsPanel({ copy }: { copy: ShowcaseCopy["docsPanel"] }) {
  return (
    <div className="wf-docs">
      <div className="wf-docs-head">
        <span className="wf-doc-pill">
          <span className="win-title">{copy.docName}</span>
          <Stroke d={D.chevronDown} size={12} />
        </span>
      </div>
      <div className="wf-docs-toolbar" aria-hidden="true">
        <span className="wf-docs-tab">
          {copy.tabLabel}
          <Stroke d={D.chevronDown} size={10} />
        </span>
        <span className="wf-docs-serif-t">T</span>
        <span className="wf-docs-sep" />
        <Stroke d={D.table} size={13} width={1.8} />
        <Stroke d={D.image} size={13} width={1.8} />
        <span className="wf-docs-mode">
          <Stroke d={D.penLine} size={12} width={1.8} />
          <span>{copy.editing}</span>
          <Stroke d={D.chevronDown} size={10} />
        </span>
        <span className="wf-docs-meta">
          <span className="wf-docs-avatars">
            <span className="wf-docs-avatar wf-docs-avatar--you">{copy.youAvatar}</span>
            <span className="wf-docs-avatar wf-docs-avatar--ai">AI</span>
          </span>
          <Stroke d={D.moreHorizontal} size={14} width={1.8} />
        </span>
      </div>
      <div className="wf-docs-body">
        <p className="wf-docs-h1">{copy.heading}</p>
        <p className="wf-docs-p">{copy.intro}</p>
        <p className="wf-docs-h2">{copy.fieldsHeading}</p>
        <div className="wf-docs-table">
          <div className="wf-docs-row wf-docs-row--head">
            <span>{copy.colField}</span>
            <span>{copy.colType}</span>
            <span>{copy.colNote}</span>
          </div>
          <div className="wf-docs-row">
            <span className="wf-mono">maxOfflineRoutes</span>
            <span>int</span>
            <span className="wf-docs-note">{copy.row1Note}</span>
          </div>
          <div className="wf-docs-row">
            <span className="wf-mono">wifiOnlyThreshold</span>
            <span>number</span>
            <span className="wf-docs-note">{copy.row2Note}</span>
          </div>
        </div>
        <p className="wf-docs-h2">{copy.checklistHeading}</p>
        <ul className="wf-docs-checks">
          {copy.checks.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function FlowArrow({ label }: { label: string }) {
  return (
    <div className="wf-ujr-edge" aria-hidden="true">
      <div className="wf-ujr-edge-line" />
      <svg className="wf-ujr-edge-tip" width="7" height="10" viewBox="0 0 7 10" fill="none">
        <polyline
          points="1 1 6 5 1 9"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="wf-ujr-edge-label">{label}</span>
    </div>
  );
}

export function WorkflowReviewPanel({ copy }: { copy: ShowcaseCopy["reviewPanel"] }) {
  return (
    <div className="ws-browser wf-review">
      <div className="wf-ujr">
        <div className="wf-ujr-header" aria-hidden="true">
          <div className="wf-ujr-titles">
            <span className="wf-ujr-name">UI Journey Review</span>
            <span className="wf-ujr-sub">{copy.subtitle}</span>
          </div>
        </div>

        <div className="wf-ujr-stage">
          <div className="wf-ujr-bypass" aria-hidden="true">
            <div className="wf-ujr-bypass-arc" />
            <span className="wf-ujr-bypass-label">{copy.offlineBypass}</span>
          </div>

          <div className="wf-ujr-flow" aria-hidden="true">
            <div className="wf-ujr-node">
              <span className="wf-ujr-node-title">{SCREEN_NAMES.explore}</span>
              <span className="wf-ujr-node-sub">{copy.exploreState}</span>
              <div className="wf-ujr-screen">
                <Image src="/app-screens/explore.webp" width={402} height={874} alt="" />
              </div>
              <span className="wf-ujr-branch-btn">
                <span>{copy.branchesButton}</span>
                <span className="wf-ujr-branch-caret">
                  <Stroke d={D.chevronRight} size={10} width={2.2} />
                </span>
              </span>
            </div>

            <FlowArrow label={copy.edgeOpen} />

            <div className="wf-ujr-decision">
              <div className="wf-ujr-stem" />
              <div className="wf-ujr-hex">
                <svg width="76" height="48" viewBox="0 0 76 48" aria-hidden="true">
                  <polygon points="12,1 64,1 75,24 64,47 12,47 1,24" strokeWidth="1.2" />
                </svg>
                <span>
                  {copy.decisionLine1}
                  <br />
                  {copy.decisionLine2}
                </span>
              </div>
            </div>

            <FlowArrow label={copy.edgeOnline} />

            <div className="wf-ujr-node">
              <span className="wf-ujr-node-title">{SCREEN_NAMES.trail}</span>
              <span className="wf-ujr-node-sub">{copy.trailState}</span>
              <div className="wf-ujr-screen">
                <Image src="/app-screens/trail.webp" width={402} height={874} alt="" />
              </div>
            </div>

            <FlowArrow label={copy.edgeSave} />

            <div className="wf-ujr-node">
              <span className="wf-ujr-node-title">{SCREEN_NAMES.saved}</span>
              <span className="wf-ujr-node-sub">{copy.savedState}</span>
              <div className="wf-ujr-screen">
                <Image src="/app-screens/saved.webp" width={402} height={874} alt="" />
              </div>
            </div>
          </div>
        </div>

        <div className="wf-ujr-minimap" aria-hidden="true">
          <span className="wf-ujr-mini-screen" />
          <span className="wf-ujr-mini-hex" />
          <span className="wf-ujr-mini-screen" />
          <span className="wf-ujr-mini-screen" />
          <span className="wf-ujr-mini-view" />
        </div>

        <div className="wf-ujr-controls" aria-hidden="true">
          <span className="wf-ujr-zoom-pill">
            <span className="wf-ujr-zoom-op">−</span>
            <span className="wf-ujr-zoom-val">100%</span>
            <span className="wf-ujr-zoom-op">+</span>
          </span>
          <span className="wf-ujr-fit-btn">
            <Stroke d={D.maximize} size={13} width={1.8} />
          </span>
        </div>
      </div>
    </div>
  );
}

export function WorkflowDataStack({ copy }: { copy: ShowcaseCopy["dataPanel"] }) {
  return (
    <div className="wf-stack" aria-hidden="true">
      {/* Layer 1 (Back-Left): Project Base Table Window */}
      <div className="wf-stack-window wf-stack-base">
        <div className="wf-stack-inner">
          <div className="wf-stack-bar">
            <span className="ws-traffic wf-stack-traffic">
              <i style={{ background: "#FF5F57" }} />
              <i style={{ background: "#FEBC2E" }} />
              <i style={{ background: "#28C840" }} />
            </span>
            <span className="wf-stack-title">{copy.baseTitle}</span>
          </div>
          <div className="wf-base-tabs">
            <div className="wf-base-tab-list">
              {copy.views.map((view, index) => (
                <span key={view} data-active={index === 0 || undefined}>
                  {view}
                </span>
              ))}
              <span>+</span>
            </div>
            <span className="wf-mono wf-base-db">{copy.localDb}</span>
          </div>
          <div className="wf-base-grid">
            <div className="wf-base-row wf-base-row--head">
              <span>#</span>
              <span>{copy.colItem}</span>
              <span>{copy.colStatus}</span>
              <span>{copy.colBundle}</span>
              <span>{copy.colAgent}</span>
            </div>
            {copy.rows.map((row, index) => (
              <div className="wf-base-row" key={row.item}>
                <span className="wf-base-idx">{index + 1}</span>
                <span className="wf-base-item">{row.item}</span>
                <span className="wf-base-status" data-tone={DATA_ROW_TONES[index]}>
                  {row.status}
                </span>
                <span className="wf-base-num">{row.size}</span>
                <span className="wf-base-agent">{DATA_ROW_AGENTS[index]}</span>
              </div>
            ))}
            <div className="wf-base-foot">
              <span>{copy.summaryLeft}</span>
              <span className="wf-base-num">{copy.summaryRight}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Layer 2 (Upper-Right): Base Analytics / Chart Card */}
      <div className="wf-stack-card wf-stack-chart">
        <div className="wf-chart-head">
          <strong>{copy.chartTitle}</strong>
          <span className="wf-mono">v1.2</span>
        </div>
        <div className="wf-chart-donut-row">
          <svg className="wf-chart-donut" width="64" height="64" viewBox="0 0 64 64">
            <circle className="wf-donut-track" cx="32" cy="32" r="24" fill="none" strokeWidth="8" />
            <circle
              className="wf-donut-ok"
              cx="32"
              cy="32"
              r="24"
              fill="none"
              strokeWidth="8"
              strokeDasharray="113 151"
              transform="rotate(-90 32 32)"
            />
            <circle
              className="wf-donut-info"
              cx="32"
              cy="32"
              r="24"
              fill="none"
              strokeWidth="8"
              strokeDasharray="25 151"
              strokeDashoffset="-113"
              transform="rotate(-90 32 32)"
            />
            <circle
              className="wf-donut-warn"
              cx="32"
              cy="32"
              r="24"
              fill="none"
              strokeWidth="8"
              strokeDasharray="13 151"
              strokeDashoffset="-138"
              transform="rotate(-90 32 32)"
            />
          </svg>
          <div className="wf-chart-legend">
            <div>
              <span>
                <i className="wf-dot wf-dot--ok" />
                {copy.chartVerified}
              </span>
              <strong>75%</strong>
            </div>
            <div>
              <span>
                <i className="wf-dot wf-dot--info" />
                {copy.chartBuilding}
              </span>
              <strong>17%</strong>
            </div>
            <div>
              <span>
                <i className="wf-dot wf-dot--warn" />
                {copy.chartPending}
              </span>
              <strong>8%</strong>
            </div>
          </div>
        </div>
        <div className="wf-chart-trend">
          <span>{copy.chartTrend}</span>
          <div className="wf-chart-bars">
            {TREND_BARS.map((height, index) => (
              <span
                key={height}
                className="wf-chart-bar"
                data-tier={index >= 5 ? "hi" : index >= 3 ? "mid" : "lo"}
                style={{ height: `${height}%` }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Layer 3 (Lower-Left): Sheets Mini Spreadsheet */}
      <div className="wf-stack-card wf-stack-sheet">
        <div className="wf-sheet-head">
          <strong>{copy.sheetTitle}</strong>
          <span className="wf-mono">Sheets</span>
        </div>
        <div className="wf-sheet-grid">
          <div className="wf-sheet-row wf-sheet-row--head">
            <span>{copy.sheetColA}</span>
            <span>{copy.sheetColB}</span>
            <span>{copy.sheetColC}</span>
          </div>
          {SHEET_ROWS.map((row) => (
            <div className="wf-sheet-row" key={row.trail}>
              <span>{row.trail}</span>
              <span className="wf-sheet-dim">{row.tiles}</span>
              <span className={row.warn ? "wf-sheet-warn" : "wf-base-num"}>{row.size}</span>
            </div>
          ))}
          <div className="wf-sheet-row wf-sheet-row--sum">
            <span>=SUM()</span>
            <span>131</span>
            <span className="wf-base-num">56.4 MB</span>
          </div>
        </div>
      </div>

      {/* Layer 4 (Front Bottom-Right): Open Artifact Slides (PPT) Window */}
      <div className="wf-stack-window wf-stack-slides">
        <div className="wf-stack-inner">
          <div className="wf-stack-bar">
            <span className="ws-traffic wf-stack-traffic">
              <i style={{ background: "#FF5F57" }} />
              <i style={{ background: "#FEBC2E" }} />
              <i style={{ background: "#28C840" }} />
            </span>
            <span className="wf-slide-pill">
              <span>{copy.slidesTitle}</span>
              <Stroke d={D.chevronDown} size={11} />
            </span>
          </div>
          <div className="wf-slides-body">
            <div className="wf-slides-rail">
              <div className="wf-slides-rail-head">
                <strong>{copy.addSlide}</strong>
                <span>
                  {copy.viewMenu} <Stroke d={D.chevronDown} size={9} />
                </span>
              </div>
              <div className="wf-slides-thumbs">
                <div className="wf-slide-thumb-row">
                  <span className="wf-slide-num wf-slide-num--active">1</span>
                  <div className="wf-slide-thumb wf-slide-thumb--hero">
                    <strong>Weekend Atlas</strong>
                    <span>{copy.slide1Thumb}</span>
                  </div>
                </div>
                <div className="wf-slide-thumb-row">
                  <span className="wf-slide-num">2</span>
                  <div className="wf-slide-thumb wf-slide-thumb--sage">
                    <strong>{copy.slide2Title}</strong>
                    <span>{copy.slide2Sub}</span>
                  </div>
                </div>
                <div className="wf-slide-thumb-row">
                  <span className="wf-slide-num">3</span>
                  <div className="wf-slide-thumb wf-slide-thumb--sand">
                    <strong>{copy.slide3Title}</strong>
                    <span>{copy.slide3Sub}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="wf-slides-stage">
              <span className="wf-slides-zoom">
                <Stroke d={D.play} size={11} width={2} />
                <span>25%</span>
                <Stroke d={D.chevronDown} size={10} />
              </span>
              <div className="wf-slide-canvas">
                <p className="wf-slide-title">Weekend Atlas v1.2</p>
                <p>{copy.slideBody}</p>
                <div className="wf-slide-metrics">
                  {copy.slideMetrics.map((metric, index) => (
                    <span key={metric}>
                      {index > 0 ? <em aria-hidden="true">·</em> : null}
                      {metric}
                    </span>
                  ))}
                </div>
              </div>
              <div className="wf-slides-dock">
                <Stroke d={D.mousePointer} size={12} width={1.8} />
                <Stroke d={D.type} size={12} width={1.8} />
                <Stroke d={D.image} size={12} width={1.8} />
                <Stroke d={D.square} size={12} width={1.8} />
                <Stroke d={D.pencilLine} size={12} width={1.8} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function WorkflowPrCard({ copy }: { copy: ShowcaseCopy["prPanel"] }) {
  return (
    <div className="wf-pr-card">
      <div className="wf-pr-card-head">
        <span className="wf-pr-card-glyph">
          <Stroke d={D.gitPullRequestArrow} size={13} width={2} />
        </span>
        <div className="wf-pr-card-meta">
          <div className="wf-pr-card-title">
            <span className="wf-mono">#242</span> cellular 30 MB prompt
          </div>
          <div className="wf-mono wf-pr-card-branch">
            feat/offline-prompt → main · {copy.filesChanged} <span className="wf-pr-add">+118</span>{" "}
            <span className="wf-pr-del">-24</span>
          </div>
        </div>
      </div>
      <div className="wf-pr-card-row">
        <span className="wf-pr-card-icon wf-pr-card-icon--ok">
          <Stroke d={D.circleCheck} size={12} width={2} />
        </span>
        <span>{copy.checksPassed}</span>
        <span className="wf-mono wf-pr-card-count">3/3</span>
      </div>
      <div className="wf-pr-card-row">
        <span className="wf-pr-card-icon wf-pr-card-icon--warn">
          <Stroke d={D.message} size={12} width={1.9} />
        </span>
        <span>{copy.unresolvedReviews}</span>
      </div>
      <div className="wf-pr-card-foot">
        <span className="wf-pr-card-link">
          <span>{copy.openDetails}</span>
          <Stroke d={D.arrowUpRight} size={10} width={2} />
        </span>
        <span className="wf-pr-card-action">{copy.cardAction}</span>
      </div>
    </div>
  );
}

export function WorkflowPrPanel({ copy }: { copy: ShowcaseCopy["prPanel"] }) {
  const [beforeIssue, afterIssue] = copy.description.split("{issue}");

  return (
    <div className="wf-pr" aria-hidden="true">
      <div className="wf-pr-top">
        <div className="wf-pr-crumbs">
          <span className="wf-pr-repo">weekend-atlas/app</span>
          <span className="wf-pr-num">
            <span>#242</span>
            <Stroke d={D.arrowUpRight} size={10} width={2.1} />
          </span>
        </div>
        <div className="wf-pr-actions">
          <span className="wf-pr-btn-primary">{copy.squashMerge}</span>
          <span className="wf-pr-btn-outline">
            <span>{copy.checkout}</span>
            <Stroke d={D.chevronDown} size={10} width={2} />
          </span>
        </div>
      </div>

      <div className="wf-pr-header">
        <p className="wf-pr-title">feat(offline): prompt on cellular above 30 MB</p>
        <div className="wf-pr-meta-row">
          <span>
            <strong>jimmy</strong> · {copy.updatedAgo}
          </span>
          <span className="wf-mono wf-pr-cmd">gh pr checkout 242</span>
        </div>
        <div className="wf-pr-branch-row">
          <span className="wf-mono wf-pr-branches">
            <strong>main</strong>
            <Stroke d={D.arrowLeft} size={11} width={1.9} />
            <span>feat/offline-prompt</span>
          </span>
          <span className="wf-mono wf-pr-stat">
            {copy.filesChanged} <span className="wf-pr-add">+118</span>{" "}
            <span className="wf-pr-del">-24</span>
          </span>
        </div>
      </div>

      <div className="wf-pr-tabbar">
        <div className="wf-pr-seg">
          <span data-active="">{copy.tabSummary}</span>
          <span>{copy.tabGuide}</span>
          <span>{copy.tabCode}</span>
        </div>
        <span className="wf-pr-checks">
          <span className="wf-pr-checks-icon">
            <Stroke d={D.check} size={12} width={2.2} />
          </span>
          <span>{copy.checksPassed}</span>
        </span>
      </div>

      <div className="wf-pr-body">
        <div className="wf-pr-kv-list">
          <div className="wf-pr-kv">
            <span className="wf-pr-kv-label">{copy.reviewersLabel}</span>
            <span className="wf-pr-approved">{copy.approved}</span>
          </div>
          <div className="wf-pr-kv">
            <span className="wf-pr-kv-label">{copy.labelsLabel}</span>
            <span className="wf-pr-labels">
              <span className="wf-pr-label wf-pr-label--indigo">offline</span>
              <span className="wf-pr-label wf-pr-label--teal">ios</span>
            </span>
          </div>
        </div>

        <div className="wf-pr-section">
          <div className="wf-pr-sec-head">
            <span className="wf-pr-sec-title">
              <Stroke d={D.chevronDown} size={11} width={2} />
              <span>{copy.descriptionLabel}</span>
            </span>
          </div>
          <p className="wf-pr-desc">
            {beforeIssue}
            <span className="wf-pr-issue-ref">#148</span>
            {afterIssue}
          </p>
        </div>

        <div className="wf-pr-section wf-pr-section--grow">
          <div className="wf-pr-sec-head">
            <span className="wf-pr-sec-title">
              <Stroke d={D.chevronDown} size={11} width={2} />
              <span>{copy.commentsHeading}</span>
            </span>
            <span className="wf-pr-hidden-note">{copy.hiddenCount}</span>
          </div>
          <article className="wf-pr-comment">
            <div className="wf-pr-comment-head">
              <span className="wf-pr-comment-meta">
                <strong>review-bot</strong> · {copy.commentAgo} ·{" "}
                <strong className="wf-mono wf-pr-p1">P1</strong>
              </span>
              <span className="wf-pr-comment-actions">
                {copy.fixAction} · {copy.addToChat}
              </span>
            </div>
            <div className="wf-pr-comment-body">
              <div className="wf-mono wf-pr-comment-path">src/offline/OfflineBanner.tsx:84</div>
              <p>{copy.commentBody}</p>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
