"use client";

/**
 * [INPUT]: Uses localized sidebar chrome and usage copy, Agent logos, Antigravity icon asset, and shared window theme state.
 * [OUTPUT]: Exports ProductSidebarFooter with real-product settings shortcut, per-agent quota rings, and clickable cascade/settings popovers.
 * [POS]: Interactive footer control row mounted inside ProductSidebar for the homepage hero.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { DemoData } from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../icons";

type UsageDriver = "codex" | "antigravity" | "claude";
type PreviewTheme = "light" | "dark";

interface UsageWindowSpec {
  readonly id: string;
  readonly label: string;
  readonly left: number;
  readonly tick: number;
  readonly shortReset: string;
  readonly resetDuration: string;
  readonly pace: "under" | "on" | "ahead";
}

interface UsageAgentSpec {
  readonly id: UsageDriver;
  readonly name: string;
  readonly plan: string;
  readonly windows: readonly UsageWindowSpec[];
}

const RING_RADIUS = 8.45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function ProviderBrandMark({ driver, size }: { driver: UsageDriver; size: number }) {
  if (driver === "codex") return <AgentLogo backend="codex" size={size} />;
  if (driver === "claude") return <AgentLogo backend="claude" size={size} />;
  return (
    <img
      src="/antigravity-icon.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="sf-antigravity-img"
    />
  );
}

function SidebarAgentRingGlyph({
  driver,
  remainingPercent,
}: {
  driver: UsageDriver;
  remainingPercent: number;
}) {
  const ratio = Math.max(0.04, Math.min(1, remainingPercent / 100));
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);

  return (
    <span className="sf-ring-glyph" aria-hidden="true">
      <svg className="sf-ring-svg" viewBox="0 0 20 20">
        <circle className="sf-ring-track" cx="10" cy="10" r={RING_RADIUS} />
        <circle
          className="sf-ring-arc"
          cx="10"
          cy="10"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="sf-ring-logo">
        <ProviderBrandMark driver={driver} size={driver === "antigravity" ? 11 : 10.5} />
      </span>
    </span>
  );
}

function pickPrimaryWindow(windows: readonly UsageWindowSpec[]): UsageWindowSpec {
  let primary = windows[0];
  for (let index = 1; index < windows.length; index += 1) {
    if (windows[index].left < primary.left) primary = windows[index];
  }
  return primary;
}

function buildUsageAgents(copy: DemoData["copy"]["sidebarFooter"]): readonly UsageAgentSpec[] {
  return [
    {
      id: "codex",
      name: "Codex",
      plan: "Pro",
      windows: [
        {
          id: "5h",
          label: copy.window5h,
          left: 93,
          tick: 74,
          shortReset: copy.shortDurations.codex5h,
          resetDuration: copy.durations.codex5h,
          pace: "under",
        },
        {
          id: "7d",
          label: copy.window7d,
          left: 96,
          tick: 78,
          shortReset: copy.shortDurations.codex7d,
          resetDuration: copy.durations.codex7d,
          pace: "under",
        },
      ],
    },
    {
      id: "antigravity",
      name: "Antigravity",
      plan: "Pro",
      windows: [
        {
          id: "5h",
          label: copy.window5h,
          left: 75,
          tick: 68,
          shortReset: copy.shortDurations.antigravity5h,
          resetDuration: copy.durations.antigravity5h,
          pace: "on",
        },
        {
          id: "weekly",
          label: copy.windowWeekly,
          left: 88,
          tick: 71,
          shortReset: copy.shortDurations.antigravityWeekly,
          resetDuration: copy.durations.antigravityWeekly,
          pace: "under",
        },
      ],
    },
    {
      id: "claude",
      name: "Claude Code",
      plan: "Max",
      windows: [
        {
          id: "session",
          label: copy.windowSession,
          left: 68,
          tick: 72,
          shortReset: copy.shortDurations.claudeSession,
          resetDuration: copy.durations.claudeSession,
          pace: "ahead",
        },
        {
          id: "weekly",
          label: copy.windowWeekly,
          left: 74,
          tick: 64,
          shortReset: copy.shortDurations.claudeWeekly,
          resetDuration: copy.durations.claudeWeekly,
          pace: "on",
        },
      ],
    },
  ];
}

function readDocumentTheme(): PreviewTheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function ProductSidebarFooter({
  chrome,
  footerCopy,
  previewTheme = null,
  onPreviewThemeChange,
}: {
  chrome: DemoData["copy"]["chrome"];
  footerCopy: DemoData["copy"]["sidebarFooter"];
  previewTheme?: PreviewTheme | null;
  onPreviewThemeChange?: (theme: PreviewTheme) => void;
}) {
  const [openPopover, setOpenPopover] = useState<"usage" | "settings" | null>(null);
  const [selectedDriver, setSelectedDriver] = useState<UsageDriver>("codex");
  const [docTheme, setDocTheme] = useState<PreviewTheme>("light");
  const hostRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);

  const effectiveTheme = previewTheme ?? docTheme;

  const closePopover = (restoreFocus: boolean) => {
    setOpenPopover(null);
    if (restoreFocus) openerRef.current?.focus();
  };

  useEffect(() => {
    const sync = () => setDocTheme(readDocumentTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!openPopover) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !hostRef.current?.contains(event.target)) {
        setOpenPopover(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenPopover(null);
        openerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [openPopover]);

  const agents = buildUsageAgents(footerCopy).map((agent) => {
    const primary = pickPrimaryWindow(agent.windows);
    return {
      ...agent,
      remainingPercent: primary.left,
      shortReset: primary.shortReset,
    };
  });
  const activeAgent = agents.find((agent) => agent.id === selectedDriver) ?? agents[0];
  const paceCopy = {
    under: footerCopy.paceUnder,
    on: footerCopy.paceOn,
    ahead: footerCopy.paceAhead,
  };

  const toggleUsageRing = (driver: UsageDriver, trigger: HTMLButtonElement) => {
    openerRef.current = trigger;
    if (openPopover === "usage" && selectedDriver === driver) {
      setOpenPopover(null);
      return;
    }
    setSelectedDriver(driver);
    setOpenPopover("usage");
  };

  const toggleSettings = (trigger: HTMLButtonElement) => {
    openerRef.current = trigger;
    setOpenPopover((current) => (current === "settings" ? null : "settings"));
  };

  const handleListboxKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const focusedDriver =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.dataset.sidebarUsageRow
        : undefined;
    const currentId = focusedDriver ?? selectedDriver;
    const currentIndex = agents.findIndex((agent) => agent.id === currentId);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % agents.length;
    } else if (event.key === "ArrowUp") {
      nextIndex =
        currentIndex < 0 ? agents.length - 1 : (currentIndex - 1 + agents.length) % agents.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = agents.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextAgent = agents[nextIndex];
    setSelectedDriver(nextAgent.id);
    const nextButton = event.currentTarget.querySelector<HTMLButtonElement>(
      `[data-sidebar-usage-row="${nextAgent.id}"]`,
    );
    nextButton?.focus();
  };

  return (
    <div className="sidebar-foot-host" ref={hostRef}>
      <div className="sidebar-foot">
        <button
          type="button"
          className="sf-btn"
          aria-label={chrome.settings}
          title={chrome.settings}
          aria-expanded={openPopover === "settings"}
          data-active={openPopover === "settings" ? "true" : undefined}
          onClick={(event) => toggleSettings(event.currentTarget)}
        >
          <Stroke d={D.settings} size={16} width={1.8} />
        </button>

        <div className="sf-rings">
          {agents.map((agent) => {
            const active = openPopover === "usage" && selectedDriver === agent.id;
            const ariaLabel = footerCopy.ringAriaLabel
              .replace("{agent}", agent.name)
              .replace("{left}", String(agent.remainingPercent));
            return (
              <button
                key={agent.id}
                type="button"
                className="sf-ring-btn"
                aria-label={ariaLabel}
                title={ariaLabel}
                aria-expanded={active}
                data-active={active ? "true" : undefined}
                onClick={(event) => toggleUsageRing(agent.id, event.currentTarget)}
              >
                <SidebarAgentRingGlyph
                  driver={agent.id}
                  remainingPercent={agent.remainingPercent}
                />
              </button>
            );
          })}
        </div>
      </div>

      {openPopover === "usage" ? (
        <div className="sf-popover-anchor" role="dialog" aria-label={footerCopy.usageDialogLabel}>
          <div className="sf-glass-card su-list-card">
            <div
              className="su-listbox"
              role="listbox"
              aria-label={footerCopy.usageListLabel}
              onKeyDown={handleListboxKeyDown}
            >
              {agents.map((agent) => {
                const selected = agent.id === activeAgent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    className="su-row"
                    role="option"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    data-sidebar-usage-row={agent.id}
                    onMouseEnter={(event) => {
                      setSelectedDriver(agent.id);
                      if (
                        event.currentTarget.parentElement?.contains(document.activeElement) &&
                        document.activeElement !== event.currentTarget
                      ) {
                        event.currentTarget.focus({ preventScroll: true });
                      }
                    }}
                    onFocus={() => setSelectedDriver(agent.id)}
                    onClick={() => setSelectedDriver(agent.id)}
                  >
                    <span className="su-row-icon" aria-hidden="true">
                      <ProviderBrandMark driver={agent.id} size={14} />
                    </span>
                    <span className="su-row-name">
                      <span className="su-row-title">{agent.name}</span>
                      <span className="su-row-plan">· {agent.plan}</span>
                    </span>
                    <span className="su-row-reset">{agent.shortReset}</span>
                    <span className="su-mini-bar" aria-hidden="true">
                      <span
                        className="su-mini-fill"
                        style={{ width: `${agent.remainingPercent}%` }}
                      />
                    </span>
                    <span className="su-row-pct">{agent.remainingPercent}%</span>
                    <span className="su-row-chev" aria-hidden="true">
                      <Stroke d={D.chevronRight} size={12} width={2} />
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="su-foot">
              <button type="button" className="su-close-btn" onClick={() => closePopover(true)}>
                {footerCopy.close}
              </button>
            </div>
          </div>

          <div className="sf-glass-card su-detail-card">
            <div className="su-detail-head">
              <div className="su-detail-brand">
                <span className="su-row-icon" aria-hidden="true">
                  <ProviderBrandMark driver={activeAgent.id} size={15} />
                </span>
                <span className="su-detail-name">{activeAgent.name}</span>
                <span className="su-row-plan">· {activeAgent.plan}</span>
              </div>
              <span className="su-detail-updated">{footerCopy.updatedJustNow}</span>
            </div>
            <div className="su-detail-body">
              {activeAgent.windows.map((win) => (
                <div className="su-meter" key={win.id}>
                  <div className="su-meter-top">
                    <span className="su-meter-label">{win.label}</span>
                    <span className="su-meter-left">
                      {footerCopy.leftPercent.replace("{left}", String(win.left))}
                    </span>
                  </div>
                  <span className="su-meter-track">
                    <span className="su-meter-fill" style={{ width: `${win.left}%` }} />
                    <span
                      className="su-meter-tick"
                      style={{ left: `${win.tick}%` }}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="su-meter-sub">
                    <span>{footerCopy.resetsIn.replace("{duration}", win.resetDuration)}</span>
                    <span>{paceCopy[win.pace]}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {openPopover === "settings" ? (
        <div className="sf-popover-anchor" role="dialog" aria-label={footerCopy.settingsTitle}>
          <div className="sf-glass-card sf-settings-card">
            <div className="sf-settings-head">
              <span>{footerCopy.settingsTitle}</span>
              <button type="button" className="su-close-btn" onClick={() => closePopover(true)}>
                {footerCopy.close}
              </button>
            </div>
            <div className="sf-settings-body">
              {onPreviewThemeChange ? (
                <div className="sf-setting-row">
                  <span className="sf-setting-key">{footerCopy.appearance}</span>
                  <div className="sf-seg">
                    <button
                      type="button"
                      className="sf-seg-btn"
                      aria-pressed={effectiveTheme === "light"}
                      onClick={() => onPreviewThemeChange("light")}
                    >
                      {footerCopy.light}
                    </button>
                    <button
                      type="button"
                      className="sf-seg-btn"
                      aria-pressed={effectiveTheme === "dark"}
                      onClick={() => onPreviewThemeChange("dark")}
                    >
                      {footerCopy.dark}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="sf-setting-row">
                <span className="sf-setting-key">{footerCopy.sidebarQuota}</span>
                <span className="sf-setting-val">{footerCopy.agentRings}</span>
              </div>
              <div className="sf-setting-row">
                <span className="sf-setting-key">{footerCopy.approvals}</span>
                <span className="sf-setting-val">{chrome.approveForMe}</span>
              </div>
              <div className="sf-setting-row">
                <span className="sf-setting-key">{footerCopy.privacy}</span>
                <span className="sf-setting-val">{footerCopy.privacyValue}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
