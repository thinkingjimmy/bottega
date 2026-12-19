/**
 * [INPUT]: Uses Agent identities and localized handoff copy.
 * [OUTPUT]: Exports the shared Handoff transcript, ordered tasks, and localized elapsed time.
 * [POS]: Shared transcript and duration formatter for the homepage Handoff reel and workspace stories.
 * [PROTOCOL]: Update this header when making changes.
 */

import { backendLabel, type AgentId } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo } from "../../icons";

export const HANDOFF_TASKS = [
  { agent: "codex", seconds: 134 },
  { agent: "kimi", seconds: 98 },
] as const;

function AgentAvatar({ agent, completed = false }: { agent: AgentId; completed?: boolean }) {
  return (
    <span className="handoff-avatar" data-completed={completed || undefined} aria-hidden="true">
      <AgentLogo backend={agent} size={14} />
    </span>
  );
}

export function HandoffElapsed({ seconds, locale }: { seconds: number; locale: Locale }) {
  const units = [
    ["minute", Math.floor(seconds / 60)],
    ["second", seconds % 60],
  ] as const;
  const label = units
    .map(([unit, value]) =>
      new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value),
    )
    .join(" ");
  return <time dateTime={`PT${seconds}S`}>{label}</time>;
}

type HandoffProps = {
  copy: SiteCatalog["demo"]["handoff"];
  locale: Locale;
};

export function HandoffTranscript({ copy, locale }: HandoffProps) {
  const count = String(HANDOFF_TASKS.length);
  const claudeLabel = backendLabel("claude");
  return (
    <div className="handoff-body">
      <p className="bubble handoff-request">
        <span className="sr-only">{copy.userLabel} </span>
        {copy.request}
      </p>

      <div className="handoff-reply">
        <AgentAvatar agent="claude" />
        <div className="handoff-labels">
          <p className="handoff-speaker">{claudeLabel}</p>
          <p>{copy.reply}</p>
        </div>
      </div>

      <div className="handoff-group">
        <div className="handoff-row">
          <span className="handoff-avatars">
            {HANDOFF_TASKS.map(({ agent }) => (
              <AgentAvatar key={agent} agent={agent} />
            ))}
          </span>
          <span className="handoff-labels">
            <span className="handoff-title">{copy.groupLabel.replace("{count}", count)}</span>
            <span className="handoff-meta">{copy.completed.replace("{count}", count)}</span>
          </span>
          <HandoffElapsed locale={locale} seconds={142} />
        </div>

        <ul className="handoff-tasks" role="list">
          {HANDOFF_TASKS.map((task) => {
            const { agent, seconds } = task;
            const { title, summary } = copy.tasks[agent];
            return (
              <li className="handoff-row" key={agent}>
                <AgentAvatar agent={agent} completed />
                <span className="handoff-labels">
                  <span className="handoff-title">{title}</span>
                  <span className="handoff-meta">
                    <strong>{backendLabel(agent)}</strong> · {summary}
                  </span>
                </span>
                <HandoffElapsed locale={locale} seconds={seconds} />
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
