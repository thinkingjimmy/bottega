/**
 * [INPUT]: Uses Agent identities, localized handoff copy, and optional task selection controls.
 * [OUTPUT]: Exports the shared Handoff transcript and framed detail-page figure, ordered tasks, and localized elapsed time.
 * [POS]: Shared transcript for the homepage Handoff reel and Agents detail page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { backendLabel, type AgentId } from "@/lib/agents";
import type { SiteCatalog } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/locale";
import { AgentLogo, D, Stroke } from "../../icons";

export const HANDOFF_TASKS = [
  { agent: "codex", seconds: 134 },
  { agent: "kimi", seconds: 98 },
] as const;

export type HandoffTask = (typeof HANDOFF_TASKS)[number];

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
  details?: {
    id: string;
    selected: HandoffTask | null;
    onOpen: (task: HandoffTask, opener: HTMLButtonElement) => void;
  };
};

export function HandoffFigure({ copy, locale, details }: HandoffProps) {
  const claudeLabel = backendLabel("claude");
  return (
    <div className="fig-panel handoff-window">
      <div className="handoff-head">
        <AgentAvatar agent="claude" />
        <div className="handoff-labels">
          <p className="handoff-title">{copy.chatTitle}</p>
          <p className="handoff-meta">{claudeLabel}</p>
        </div>
      </div>

      <HandoffTranscript copy={copy} locale={locale} details={details} />
    </div>
  );
}

export function HandoffTranscript({ copy, locale, details }: HandoffProps) {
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
            const row = (
              <>
                <AgentAvatar agent={agent} completed />
                <span className="handoff-labels">
                  <span className="handoff-title">{title}</span>
                  <span className="handoff-meta">
                    <strong>{backendLabel(agent)}</strong> · {summary}
                  </span>
                </span>
                <HandoffElapsed locale={locale} seconds={seconds} />
              </>
            );
            return (
              <li className={details ? undefined : "handoff-row"} key={agent}>
                {details ? (
                  <button
                    type="button"
                    className="handoff-row afd-handoff-task"
                    aria-controls={details.id}
                    aria-expanded={details.selected?.agent === agent}
                    onClick={(event) => details.onOpen(task, event.currentTarget)}
                  >
                    {row}
                    <Stroke d={D.chevronRight} size={15} />
                  </button>
                ) : (
                  row
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
