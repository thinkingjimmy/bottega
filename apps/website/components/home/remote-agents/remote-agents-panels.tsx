/**
 * [INPUT]: Uses next/image, BACKENDS, localized SiteCatalog agents showcase copy, and shared AgentLogo icons.
 * [OUTPUT]: Exports RemoteBridgePanel (Option 4A phone-to-Mac command bridge) and BringYourAgentsPanel (conceptual CLI-to-Bottega hub diagram).
 * [POS]: Step 01 and Step 02 visual panels rendered inside RemoteAgentsShowcase in components/home/remote-agents/remote-agents-showcase.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import Image from "next/image";
import { BACKENDS } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import { AgentLogo } from "../../icons";

type RemoteShowcaseCopy = SiteCatalog["home"]["agents"]["showcase"];

const DIFF_FILES = [
  { name: "src/offline/cacheBanner.tsx", delta: "+48 −12" },
  { name: "src/screens/TrailDetail.tsx", delta: "+24 −4" },
  { name: "src/offline/cache.test.ts", delta: "+7" },
] as const;

export function RemoteBridgePanel({
  copy,
  time,
}: {
  copy: RemoteShowcaseCopy["bridgePanel"];
  time: string;
}) {
  return (
    <div className="ra-bridge" aria-hidden="true">
      {/* Left: iPhone Commander (away on 5G) */}
      <div className="ra-endpoint ra-endpoint--phone">
        <span className="ra-beacon">
          <i className="ra-dot ra-dot--blue" />
          <span>{copy.phoneBeacon}</span>
        </span>
        <div className="ra-iphone">
          <div className="ra-iphone-screen">
            <span className="ra-iphone-island" />
            <div className="ra-iphone-status">
              <span>{time}</span>
              <span className="ra-iphone-net">5G</span>
            </div>
            <div className="ra-iphone-head">
              <div>
                <div className="ra-iphone-title">{copy.threadTitle}</div>
                <div className="ra-iphone-sub">{copy.phoneHost}</div>
              </div>
              <i className="ra-dot ra-dot--green" />
            </div>
            <div className="ra-iphone-body">
              <div className="ra-iphone-prompt">{copy.prompt}</div>
              <div className="ra-approve-card">
                <div className="ra-approve-head">
                  <strong>{copy.approvalTitle}</strong>
                  <span className="ra-mono ra-approve-agent">Codex</span>
                </div>
                <code className="ra-mono ra-approve-cmd">pnpm test:offline</code>
                <div className="ra-approve-ok">{copy.approvedBadge}</div>
              </div>
              <div className="ra-iphone-sync">{copy.phoneStatus}</div>
            </div>
            <div className="ra-iphone-input">
              <span>{copy.phonePlaceholder}</span>
              <span className="ra-iphone-send">↑</span>
            </div>
          </div>
        </div>
      </div>

      {/* Center: Relay-Only Bridge */}
      <div className="ra-link">
        <svg width="94" height="28" viewBox="0 0 94 28" fill="none" aria-hidden="true">
          <line
            x1="2"
            y1="14"
            x2="84"
            y2="14"
            className="ra-link-line"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <circle cx="24" cy="14" r="3.2" className="ra-link-pulse ra-link-pulse--1" />
          <circle cx="48" cy="14" r="3.2" className="ra-link-pulse ra-link-pulse--2" />
          <circle cx="70" cy="14" r="3.2" className="ra-link-pulse ra-link-pulse--3" />
          <polyline
            points="80 9 86 14 80 19"
            className="ra-link-arrow"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="ra-link-pill">
          <strong>{copy.relayTitle}</strong>
          <span>{copy.relaySub}</span>
        </div>
      </div>

      {/* Right: MacBook Pro Local Execution Window */}
      <div className="ra-endpoint ra-endpoint--mac">
        <div className="ra-beacon-row">
          <span className="ra-beacon">
            <i className="ra-dot ra-dot--green" />
            <span>{copy.macBeacon}</span>
          </span>
        </div>
        <div className="ra-mac">
          <div className="ra-mac-inner">
            <div className="ra-mac-head">
              <div className="ra-mac-head-left">
                <span className="ws-traffic ra-mac-traffic">
                  <i style={{ background: "#FF5F57" }} />
                  <i style={{ background: "#FEBC2E" }} />
                  <i style={{ background: "#28C840" }} />
                </span>
                <span className="ra-mac-title">{copy.threadTitle}</span>
              </div>
              <span className="ra-mono ra-mac-path">~/Projects/weekend-atlas</span>
            </div>

            <div className="ra-mac-body">
              <div className="ra-mac-banner">
                <span>{copy.macSynced}</span>
                <span className="ra-mono ra-mac-time">{copy.justNow}</span>
              </div>

              <div className="ra-diff-card">
                <div className="ra-diff-head">
                  <span>{copy.diffTitle}</span>
                  <span className="ra-mono">
                    <strong className="ra-diff-plus">+79</strong>{" "}
                    <span className="ra-diff-minus">−16</span>
                  </span>
                </div>
                {DIFF_FILES.map((file) => (
                  <div className="ra-diff-row" key={file.name}>
                    <code className="ra-mono">{file.name}</code>
                    <span className="ra-mono ra-diff-plus">{file.delta}</span>
                  </div>
                ))}
              </div>

              <div className="ra-mono ra-term">
                <div>
                  <span className="ra-term-prompt">$</span>pnpm test:offline
                </div>
                <div className="ra-term-pass">{copy.testPass}</div>
                <div className="ra-term-next">{copy.testSyncedBack}</div>
              </div>
            </div>

            <div className="ra-mac-foot">
              <span className="ra-mac-cli">
                <AgentLogo backend="codex" size={12} />
                <span>{copy.localCli}</span>
              </span>
              <span>{copy.filesStayLocal}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BringYourAgentsPanel({ copy }: { copy: RemoteShowcaseCopy["hubPanel"] }) {
  return (
    <div className="ra-hub" aria-hidden="true">
      <div className="ra-hub-head">
        <span className="ra-mono ra-hub-eyebrow">{copy.eyebrow}</span>
        <span className="ra-hub-status">
          <i className="ra-dot ra-dot--green" />
          <span>{copy.status}</span>
        </span>
      </div>

      <div className="ra-hub-agents">
        {BACKENDS.map((backend) => (
          <div className="ra-hub-tile" key={backend.id}>
            <span className="ra-hub-logo">
              <AgentLogo backend={backend.id} size={20} />
            </span>
            <strong>{backend.cli}</strong>
            <span className="ra-mono ra-hub-cmd">{backend.login}</span>
          </div>
        ))}
        <div className="ra-hub-tile">
          <span className="ra-hub-logo ra-hub-logo--multi">
            <AgentLogo backend="pi" size={14} />
            <AgentLogo backend="hermes" size={14} />
            <AgentLogo backend="deepseek" size={14} />
          </span>
          <strong>{copy.moreTitle}</strong>
          <span className="ra-mono ra-hub-cmd">{copy.moreSub}</span>
        </div>
      </div>

      <svg className="ra-hub-lines" viewBox="0 0 760 44" fill="none" aria-hidden="true">
        <path d="M76 0 V18 Q76 24 84 24 H380" className="ra-hub-stroke" strokeWidth="1.25" />
        <path d="M228 0 V18 Q228 24 236 24 H380" className="ra-hub-stroke" strokeWidth="1.25" />
        <path d="M380 0 V42" className="ra-hub-stroke-main" strokeWidth="1.5" />
        <path d="M532 0 V18 Q532 24 524 24 H380" className="ra-hub-stroke" strokeWidth="1.25" />
        <path d="M684 0 V18 Q684 24 676 24 H380" className="ra-hub-stroke" strokeWidth="1.25" />
        <circle cx="380" cy="24" r="3.5" className="ra-hub-node" />
        <polyline
          points="375 37 380 42 385 37"
          className="ra-hub-stroke-main"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="ra-hub-core">
        <div className="ra-hub-core-main">
          <span className="ra-hub-mark">
            <Image src="/mark.png" width={24} height={24} alt="" />
          </span>
          <div>
            <strong>{copy.hubTitle}</strong>
            <span>{copy.hubSubtitle}</span>
          </div>
        </div>
        <div className="ra-hub-badges">
          {copy.badges.map((badge) => (
            <span key={badge}>{badge}</span>
          ))}
        </div>
      </div>

      <div className="ra-hub-pillars">
        {copy.pillars.map((pillar) => (
          <div key={pillar.title}>
            <strong>{pillar.title}</strong>
            <span>{pillar.body}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
