/**
 * [INPUT]: Uses the shared Handoff transcript, localized task details, and Agent icons.
 * [OUTPUT]: Exports HandoffDemo with the first subagent pane open on load.
 * [POS]: Client interaction for the Agents detail page's cross-Agent collaboration example.
 * [PROTOCOL]: Update this header when making changes.
 */

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { backendLabel } from "@/lib/agents";
import type { Locale, SiteCatalog } from "@/lib/i18n";
import { AgentLogo, D, Stroke } from "../../icons";
import {
  HANDOFF_TASKS,
  HandoffElapsed,
  HandoffFigure,
  type HandoffTask,
} from "../../home/figures/handoff-figure";

export function HandoffDemo({
  copy,
  locale,
}: {
  copy: SiteCatalog["demo"]["handoff"];
  locale: Locale;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const [selected, setSelected] = useState<HandoffTask | null>(HANDOFF_TASKS[0]);
  const workspace = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const task = selected && { ...copy.tasks[selected.agent], ...selected };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focus moves to the pane after a visitor selects a task.
  useEffect(() => {
    if (selected && opener.current) closeButton.current?.focus();
  }, [selected]);

  function close() {
    const trigger =
      opener.current ??
      workspace.current?.querySelector<HTMLButtonElement>(
        '.afd-handoff-task[aria-expanded="true"]',
      );
    setSelected(null);
    opener.current = null;
    trigger?.focus();
  }

  return (
    <div
      className="afd-handoff-workspace"
      data-open={selected !== null}
      ref={workspace}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !selected) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <HandoffFigure
        copy={copy}
        locale={locale}
        details={{
          id,
          selected,
          onOpen: (next, button) => {
            opener.current = button;
            if (selected === next) {
              closeButton.current?.focus();
              return;
            }
            setSelected(next);
          },
        }}
      />
      <section className="afd-handoff-pane" id={id} aria-labelledby={titleId} hidden={!selected}>
        {task ? (
          <>
            <div className="afd-handoff-tabbar">
              <div className="afd-handoff-tab">
                <Stroke d={D.bot} size={15} />
                <h3 id={titleId}>{task.title}</h3>
              </div>
              <button
                className="afd-handoff-close"
                type="button"
                aria-label={copy.inspector.close}
                ref={closeButton}
                onClick={close}
              >
                <Stroke d={D.x} size={16} />
              </button>
            </div>
            <div className="afd-handoff-transcript">
              <div className="afd-handoff-parent">
                <Stroke d={D.bot} size={13} />
                <span>
                  {copy.inspector.parent} · {copy.chatTitle}
                </span>
              </div>
              <p>{task.intro}</p>
              <p>{task.report}</p>
            </div>
            <div className="afd-handoff-status">
              <AgentLogo backend={task.agent} size={14} />
              <strong>{backendLabel(task.agent)}</strong>
              <span>{copy.inspector.completed}</span>
              <HandoffElapsed locale={locale} seconds={task.seconds} />
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
