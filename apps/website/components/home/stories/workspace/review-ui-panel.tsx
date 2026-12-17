"use client";

/**
 * [INPUT]: Uses localized DemoData Review UI copy, Weekend Atlas app screen captures, shared icons, and StoryWindow/StoryChat.
 * [OUTPUT]: Exports ReviewUiWindow and ReviewUiThemeToggle, pairing a Bottega Chat column with an embedded offline UI Journey review viewer inside the Browser panel.
 * [POS]: Shared visual frame for the homepage Review UI story (02) and the dedicated /features/review-ui/ landing page.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import type { DemoData } from "@/lib/agents";
import type { Locale } from "@/lib/i18n/locale";
import { D, Stroke } from "../../../icons";
import { ReplyLink, StoryChat, StoryWindow } from "./story-window";

export type ReviewUiMode = "journey" | "branch" | "evidence";
export type ReviewUiTheme = "light" | "dark";

const REVIEW_URL = "localhost:49730/ui-reviews/weekend-atlas";
const ARTIFACT_TITLE = "Weekend Atlas · UI Review";

const SPINE_SCREENS = [
  { id: "explore", name: "01 Explore", src: "/app-screens/explore.webp" },
  { id: "trail", name: "02 Trail", src: "/app-screens/trail.webp", focus: true },
  { id: "saved", name: "03 Saved", src: "/app-screens/saved.webp" },
] as const;

export function ReviewUiThemeToggle({
  theme,
  onChange,
  label,
  lightLabel,
  darkLabel,
}: {
  theme: ReviewUiTheme;
  onChange: (theme: ReviewUiTheme) => void;
  label: string;
  lightLabel: string;
  darkLabel: string;
}) {
  return (
    <div className="rv-inline-toggle" role="group" aria-label={label}>
      <button type="button" aria-pressed={theme === "light"} onClick={() => onChange("light")}>
        {lightLabel}
      </button>
      <button type="button" aria-pressed={theme === "dark"} onClick={() => onChange("dark")}>
        {darkLabel}
      </button>
    </div>
  );
}

export function ReviewUiWindow({
  mode,
  theme,
  demo,
  locale,
}: {
  mode: ReviewUiMode;
  theme: ReviewUiTheme;
  demo: DemoData;
  locale: Locale;
}) {
  const copy = demo.copy.reviewUi;
  const chatCopy = copy.chats[mode];

  return (
    <StoryWindow
      minHeight={580}
      chat={
        <StoryChat
          demo={demo}
          locale={locale}
          agent="claude"
          title={copy.chatTitle}
          request={chatCopy.request}
          seconds={192}
          attachment={{ icon: D.shieldCheck, label: ARTIFACT_TITLE }}
        >
          <p>
            {chatCopy.reply}
            {mode === "journey" ? <ReplyLink label={copy.openMapLink} /> : null}
          </p>
        </StoryChat>
      }
      panel={
        <div className="ws-browser">
          <div className="ws-chrome">
            <span className="ws-icon-btn">
              <Stroke d={D.arrowLeft} size={15} width={1.8} />
            </span>
            <span className="ws-icon-btn" data-dim>
              <Stroke d={D.arrowRight} size={15} width={1.8} />
            </span>
            <span className="ws-icon-btn">
              <Stroke d={D.refreshCw} size={14} width={1.8} />
            </span>
            <span className="ws-url">
              <span className="ws-favicon" />
              <span>{REVIEW_URL}</span>
              <Stroke d={D.externalLink} size={13} width={1.8} />
            </span>
            <span className="ws-icon-btn">
              <Stroke d={D.camera} size={15} width={1.8} />
            </span>
            <span className="ws-icon-btn">
              <Stroke d={D.moreHorizontal} size={15} width={1.8} />
            </span>
          </div>

          <div className="ujr-embed" data-ujr-theme={theme} data-ujr-mode={mode}>
            <div className="ujr-embed-bar">
              <div className="ujr-embed-title">
                <strong>{copy.viewerTitle}</strong>
                <span>{copy.viewerSubtitle}</span>
              </div>
              <div className="ujr-embed-controls">
                <span className="ujr-ctrl-chip">
                  {theme === "light" ? copy.themeLight : copy.themeDark}
                </span>
                <span className="ujr-ctrl-chip">100%</span>
                <span className="ujr-ctrl-chip ujr-ctrl-chip--strong">{copy.evidenceLabel}</span>
              </div>
            </div>

            <div className="ujr-embed-canvas">
              {mode === "evidence" ? (
                <div className="ujr-ev-modal">
                  <div className="ujr-ev-head">
                    <div>
                      <strong>{copy.evidence.title}</strong>
                      <span>{copy.evidence.subtitle}</span>
                    </div>
                    <span className="ujr-ev-pill">{copy.evidence.fixtureBadge}</span>
                  </div>

                  <div className="ujr-ev-sec">
                    <div className="ujr-ev-label">{copy.evidence.verifiedHeading}</div>
                    {copy.evidence.verified.map((item) => (
                      <div className="ujr-ev-row" key={item}>
                        <i className="ujr-ok">✓</i>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>

                  <div className="ujr-ev-sec">
                    <div className="ujr-ev-label">{copy.evidence.unverifiedHeading}</div>
                    <div className="ujr-ev-row">
                      <i className="ujr-warn">!</i>
                      <span>{copy.evidence.unverified}</span>
                    </div>
                    <div className="ujr-ev-row">
                      <i className="ujr-muted">•</i>
                      <span>{copy.evidence.limitation}</span>
                    </div>
                  </div>

                  <div className="ujr-ev-foot">
                    <span>{copy.evidence.runtime}</span>
                    <span>{copy.evidence.checksum}</span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="ujr-spine-row">
                    {SPINE_SCREENS.map((screen, index) => (
                      <div key={screen.id} style={{ display: "contents" }}>
                        <figure
                          className={`ujr-card${"focus" in screen ? " ujr-card--focus" : ""}`}
                        >
                          <div className="ujr-card-head">
                            <strong>{screen.name}</strong>
                            <span className="ujr-pass">{copy.verifiedBadge}</span>
                          </div>
                          <Image src={screen.src} width={402} height={874} alt="" />
                          <figcaption>{copy.screens[screen.id]}</figcaption>
                        </figure>
                        {index < SPINE_SCREENS.length - 1 ? (
                          <span className="ujr-edge" aria-hidden="true">
                            <i>{copy.edges[index]}</i>
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {mode === "branch" ? (
                    <div className="ujr-branch-panel">
                      <div className="ujr-branch-head">
                        <span>{copy.branchPanelTitle}</span>
                        <span className="ujr-branch-tag">{copy.branchPanelTag}</span>
                      </div>
                      <div className="ujr-branch-grid">
                        <div className="ujr-branch-node ujr-branch-node--warn">
                          <div className="ujr-card-head">
                            <strong>{copy.branches[0].title}</strong>
                            <span className="ujr-warn-txt">{copy.testedBadge}</span>
                          </div>
                          <p>{copy.branches[0].body}</p>
                        </div>
                        <div className="ujr-branch-node">
                          <div className="ujr-card-head">
                            <strong>{copy.branches[1].title}</strong>
                            <span className="ujr-pass">{copy.testedBadge}</span>
                          </div>
                          <p>{copy.branches[1].body}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="ujr-branch-pill-row">
                      <span className="ujr-branch-pill">{copy.branchPill}</span>
                      <span className="ujr-branch-meta">{copy.branchMeta}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      }
    />
  );
}
