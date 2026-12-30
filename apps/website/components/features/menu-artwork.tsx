/**
 * [INPUT]: Shared product and provider marks, localized control labels, and Remote Control blue presentation artwork.
 * [OUTPUT]: The three decorative Features illustrations and comparison marks.
 * [POS]: Non-interactive artwork inside the site header links.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";
import { AgentLogo, D, Glyph, Stroke, T3CodeMark } from "../icons";

export function AgentFan({ prompt }: { prompt: string }) {
  return (
    <span className="nav-agents">
      <span className="nav-agent-fan">
        {(["opencode", "claude", "codex", "kimi"] as const).map((id) => (
          <span key={id}>
            <AgentLogo backend={id} size={25} />
          </span>
        ))}
        <span className="nav-antigravity" />
      </span>
      <span className="nav-prompt">
        <Stroke d={D.plus} size={16} width={1.5} />
        <span>{prompt}</span>
        <Stroke d={D.arrowUp} size={15} width={1.8} />
      </span>
    </span>
  );
}

export function RemoteDevices() {
  return (
    <span className="nav-devices">
      <span className="nav-monitor">
        <span className="nav-workspace">
          <span className="nav-ws-side">
            <span className="nav-ws-dots">
              <i />
              <i />
              <i />
            </span>
            <span className="nav-ws-item is-active" />
            <span className="nav-ws-item" />
            <span className="nav-ws-item" />
            <span className="nav-ws-item short" />
          </span>
          <span className="nav-ws-chat">
            <span className="nav-ws-bubble" />
            <span className="nav-ws-chip" />
            <span className="nav-ws-line" />
            <span className="nav-ws-line short" />
            <span className="nav-ws-input">
              <i />
            </span>
          </span>
          <span className="nav-ws-deck">
            <span className="nav-ws-slide">
              <span className="nav-ws-slide-head" />
              <span className="nav-ws-bars">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
            <span className="nav-ws-strip">
              <span className="nav-ws-thumb is-cover" />
              <span className="nav-ws-thumb is-chart" />
              <span className="nav-ws-thumb is-list" />
              <span className="nav-ws-ring" />
            </span>
          </span>
        </span>
      </span>
      <span className="nav-tablet">
        <span className="nav-tab-screen">
          <span className="nav-tab-hero">
            <span className="nav-tab-orbit" />
            <span className="nav-tab-dot" />
            <span className="nav-tab-title" />
            <span className="nav-tab-sub" />
          </span>
          <span className="nav-tab-chart">
            <span className="nav-tab-metric" />
            <span className="nav-tab-bars">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </span>
        </span>
      </span>
      <span className="nav-phone">
        <span className="nav-phone-screen">
          <span className="nav-phone-s1">
            <span className="nav-phone-card">
              <span className="nav-phone-head" />
              <span className="nav-phone-bars">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
            <span className="nav-phone-composer">
              <i />
            </span>
          </span>
          <span className="nav-phone-s2">
            <span className="nav-phone-cover">
              <span className="nav-phone-cover-dot" />
              <span className="nav-phone-cover-title" />
              <span className="nav-phone-cover-sub" />
            </span>
            <span className="nav-phone-composer">
              <i />
            </span>
          </span>
        </span>
      </span>
    </span>
  );
}

export function ModelPicker({ copy }: { copy: SiteCatalog["nav"]["artwork"] }) {
  return (
    <span className="nav-picker">
      <span className="nav-effort">
        <span>{copy.effort}</span>
        <span>{copy.high}</span>
        <span className="nav-slider" />
        <span className="nav-speed">
          {copy.speed}
          <span>
            <Glyph d={D.zap} size={10} />
            {copy.fast}
          </span>
        </span>
      </span>
      <span className="nav-loupe">
        <span>
          <span className="nav-slider" />
        </span>
      </span>
    </span>
  );
}

export function CompareMarks() {
  return (
    <span className="nav-compare-marks" aria-hidden="true">
      <span>
        <T3CodeMark />
      </span>
      <span>
        <AgentLogo backend="codex" size={17} />
      </span>
      <span>
        <AgentLogo backend="claude" size={17} />
      </span>
      <span>
        <svg viewBox="0 0 466.73 532.09" fill="currentColor">
          <path d="M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z" />
        </svg>
      </span>
    </span>
  );
}
