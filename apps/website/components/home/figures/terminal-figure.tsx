/**
 * [INPUT]: Uses the localized open-source terminal copy (the step outputs).
 * [OUTPUT]: Exports TERMINAL_COMMANDS and TerminalFigure — fork, read the license, install, check for tracking packages, and build Bottega in a crisp product terminal window.
 * [POS]: Verification terminal rendered inside TrustTerminalCard in TrustSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";

export const TERMINAL_COMMANDS = [
  "gh repo fork thinkingjimmy/bottega --clone",
  "cd bottega && head -1 LICENSE",
  "pnpm install",
  "pnpm why posthog-js @sentry/browser mixpanel-browser",
  "vp run dist:desktop:dmg",
] as const;

export function TerminalFigure({
  copy,
}: {
  copy: SiteCatalog["home"]["trust"]["showcase"]["terminal"];
}) {
  // Each output sums up what the command shows; `pnpm why` prints nothing when no package matches.
  const steps = [
    { command: TERMINAL_COMMANDS[0], mark: "✓", output: copy.cloned, tone: "ok-mark" },
    { command: TERMINAL_COMMANDS[1], mark: "", output: "MIT License", tone: "license" },
    { command: TERMINAL_COMMANDS[2], mark: "✓", output: copy.installed, tone: "ok-mark" },
    { command: TERMINAL_COMMANDS[3], mark: "✓", output: copy.noTracking, tone: "ok" },
    { command: TERMINAL_COMMANDS[4], mark: "→", output: "release/", tone: "final" },
  ] as const;

  return (
    <div className="terminal">
      <div className="terminal-titlebar">
        <span className="terminal-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="terminal-title">~/code</span>
        <span />
      </div>
      <div className="terminal-body mono">
        {steps.map(({ command, mark, output, tone }) => (
          <div key={command} style={{ display: "contents" }}>
            <div className="terminal-line">
              <span className="terminal-prompt">$</span>
              <code>{command}</code>
            </div>
            <div className="terminal-line terminal-output" data-tone={tone}>
              <span className="terminal-mark">{mark}</span>
              <code>{output}</code>
            </div>
          </div>
        ))}
        <div className="terminal-line">
          <span className="terminal-prompt">$</span>
          <code>
            <span className="terminal-cursor" />
          </code>
        </div>
      </div>
    </div>
  );
}
