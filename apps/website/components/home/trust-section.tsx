"use client";

/**
 * [INPUT]: Uses localized SiteCatalog trust copy, REPO URL, Reveal, and shared icons.
 * [OUTPUT]: Exports TrustSection with the privacy switch, responsive verification tabs and copyable commands.
 * [POS]: Third homepage section after AgentsSection, transitioning cleanly into FaqSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { REPO } from "@/lib/release";
import { D, Glyph, Stroke } from "../icons";
import { Reveal } from "../reveal";

const COPY_RESET_MS = 1800;

const THUMB_PATHS = [
  "M8 9l-3 3 3 3m8-6l3 3-3 3",
  "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z",
  "M7 11V8a5 5 0 0110 0v3M6 11h12v9H6z",
] as const;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when clipboard permissions are unavailable.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand("copy");
    } finally {
      textarea.remove();
    }
  } catch {
    return false;
  }
}

export function TrustSection({ copy }: { copy: SiteCatalog["home"]["trust"] }) {
  const tabs = copy.console.tabs;
  const [activeTab, setActiveTab] = useState(0);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copyRequestRef = useRef(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const current = tabs[activeTab] ?? tabs[0];
  const commandBlock = current.commands.map((item) => item.cmd).join("\n");
  const copied = copyState === "copied";

  const selectTab = (index: number) => {
    copyRequestRef.current += 1;
    setActiveTab(index);
    setCopyState("idle");
    if (timerRef.current) clearTimeout(timerRef.current);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = tabs.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (activeTab + 1) % tabs.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (activeTab + tabs.length - 1) % tabs.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = last;
    }
    if (next === null) return;
    event.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  const handleCopy = async () => {
    const requestId = ++copyRequestRef.current;
    const ok = await copyText(commandBlock);
    if (copyRequestRef.current !== requestId) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopyState(ok ? "copied" : "manual");
    if (ok) {
      timerRef.current = setTimeout(() => {
        if (copyRequestRef.current === requestId) setCopyState("idle");
      }, COPY_RESET_MS);
    }
  };

  return (
    <section
      className="home-section home-section--trust"
      id="local-first"
      aria-labelledby="trust-title"
    >
      <Reveal>
        <div className="trust-wrap">
          <div className="trust-head">
            <h2 className="home-section-title trust-title" id="trust-title">
              <span className="trust-title-line">{copy.headline.line1}</span>
              <span className="trust-title-line">
                {copy.headline.line2Before}
                <span className="trust-uwrap">
                  <span>{copy.headline.line2Highlight}</span>
                  <svg
                    className="trust-ustroke"
                    viewBox="0 0 198 18"
                    fill="none"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M2 13.8 C 58 5.2, 138 4.8, 196 10.6"
                      stroke="currentColor"
                      strokeWidth="4.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <button
                  type="button"
                  className="trust-switch-btn"
                  data-step={activeTab}
                  data-markdown-ignore="true"
                  aria-label={copy.headline.switchLabel}
                  onClick={() => selectTab((activeTab + 1) % tabs.length)}
                >
                  <span className="trust-switch-thumb" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path
                        d={THUMB_PATHS[activeTab] ?? THUMB_PATHS[0]}
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </button>
              </span>
            </h2>

            <div className="trust-subrow">
              <p className="trust-lede">{copy.lede}</p>
              <a
                className="home-section-cta home-section-cta--external"
                href={REPO}
                rel="noreferrer"
                target="_blank"
              >
                <Glyph d={D.github} />
                <span>{copy.github}</span>
                <Stroke d={D.arrowUpRight} />
              </a>
            </div>
          </div>

          <div className="trust-console" aria-label={copy.showcase.ariaLabel}>
            <div
              className="trust-deck"
              role="tablist"
              aria-label={copy.console.tablistLabel}
              onKeyDown={handleKeyDown}
            >
              {tabs.map((tab, index) => {
                const isActive = index === activeTab;
                return (
                  <button
                    key={tab.badge}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    type="button"
                    role="tab"
                    id={`${baseId}-tab-${index}`}
                    aria-selected={isActive}
                    aria-labelledby={`${baseId}-title-${index}`}
                    aria-describedby={`${baseId}-body-${index}`}
                    aria-controls={`${baseId}-panel`}
                    tabIndex={isActive ? 0 : -1}
                    className="trust-deck-btn"
                    data-active={isActive || undefined}
                    onClick={() => selectTab(index)}
                  >
                    <span className="trust-deck-heading" id={`${baseId}-title-${index}`}>
                      <i className="trust-deck-dot" aria-hidden="true" />
                      <span className="trust-deck-title">{tab.title}</span>
                      <span className="trust-deck-short" data-markdown-ignore="true">
                        {tab.shortTitle}
                      </span>
                    </span>
                    <span className="trust-deck-body" id={`${baseId}-body-${index}`}>
                      {tab.body}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="trust-chamber"
              role="tabpanel"
              id={`${baseId}-panel`}
              aria-labelledby={`${baseId}-tab-${activeTab}`}
            >
              <div className="trust-code-area">
                {tabs.map((tab, index) => (
                  <div className="trust-lines" key={tab.badge} aria-hidden={index !== activeTab}>
                    {tab.commands.map((item, idx) => {
                      const isLast = idx === tab.commands.length - 1;
                      return (
                        <div className="trust-cmd-group" key={item.cmd}>
                          <div className="trust-cmd-line">
                            <span className="trust-cmd-prompt" aria-hidden="true">
                              $
                            </span>
                            <code>{item.cmd}</code>
                          </div>
                          {isLast ? (
                            <div className="trust-cmd-out-row">
                              <div className="trust-cmd-out" data-tone={item.tone}>
                                {item.out}
                              </div>
                              <button
                                type="button"
                                className="trust-copy-btn"
                                data-copied={copied || undefined}
                                aria-live="polite"
                                onClick={handleCopy}
                              >
                                <span aria-hidden={copied}>
                                  <Stroke d={D.copy} size={13} width={1.8} />
                                  {copy.showcase.copyCommands}
                                </span>
                                <span aria-hidden={!copied}>
                                  <Stroke d={D.check} size={13} width={2.2} />
                                  {copy.showcase.copied}
                                </span>
                              </button>
                            </div>
                          ) : (
                            <div className="trust-cmd-out" data-tone={item.tone}>
                              {item.out}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

                {copyState === "manual" && (
                  <label className="trust-manual">
                    <span>{copy.showcase.copyManually}</span>
                    <textarea
                      className="mono"
                      readOnly
                      rows={current.commands.length}
                      value={commandBlock}
                      onFocus={(event) => event.currentTarget.select()}
                      autoFocus
                    />
                  </label>
                )}
              </div>

              <div className="trust-console-foot">
                <p className="trust-license-note">{copy.showcase.steps.source.note}</p>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
