/**
 * [INPUT]: Uses the localized open-source story copy (the step outputs)
 * [OUTPUT]: Exports TerminalFigure — fork, read the license, install, check for tracking packages and build Bottega, in a terminal card drawn as a product window
 * [POS]: Figure of the Open source story in the Trust section; the license and no-telemetry claims checked in the same window that builds your own version
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SiteCatalog } from "@/lib/i18n";

export function TerminalFigure({ copy }: { copy: SiteCatalog["home"]["trust"]["source"] }) {
  // Each output sums up what the command shows; `pnpm why` prints nothing when no package matches.
  const steps = [
    { command: "gh repo fork thinkingjimmy/bottega --clone", mark: "✓", output: copy.cloned },
    { command: "cd bottega && head -1 LICENSE", mark: "", output: "MIT License" },
    { command: "pnpm install", mark: "✓", output: copy.installed },
    {
      command: "pnpm why posthog-js @sentry/browser mixpanel-browser",
      mark: "✓",
      output: copy.noTracking,
    },
    { command: "pnpm --filter desktop build", mark: "→", output: "out/Bottega.app" },
  ];
  return (
    <div className="terminal terminal--figure">
      <div className="terminal-titlebar">
        <span className="terminal-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="terminal-title">~/code</span>
        <span />
      </div>
      <div className="terminal-body mono">
        {steps.map(({ command, mark, output }, at) => (
          <div key={command} style={{ display: "contents" }}>
            <div className="terminal-line">
              <span className="terminal-prompt">$</span>
              <code>{command}</code>
            </div>
            <div
              className="terminal-line terminal-output"
              data-final={at === steps.length - 1 || undefined}
            >
              <span>{mark}</span>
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
