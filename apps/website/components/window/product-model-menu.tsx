"use client";

/**
 * [INPUT]: Uses React state, localized picker labels, the demo model catalog, and Agent icons.
 * [OUTPUT]: Exports the model picker, stepped reasoning control, and speed marks.
 * [POS]: Shared by the interactive Hero Composer and the pinned Agents illustration.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useState, type CSSProperties } from "react";
import {
  BACKENDS,
  MODELS,
  effortLabel,
  type AgentId,
  type Chat,
  type DemoData,
  type Model,
  type ModelSpeed,
} from "@/lib/agents";
import { AgentLogo, D, Stroke } from "../icons";

const MODEL_JUMP_COUNT = 6;
const FAVORITES = BACKENDS.map(({ id }) => ({ agent: id, model: MODELS[id][0] }));
const SPEED_LABELS = { standard: "Standard", fast: "Fast", ultrafast: "Ultrafast" } as const;

export function ModelSpeedIcon({ speed }: { speed: Exclude<ModelSpeed, "standard"> }) {
  return (
    <span className="model-speed-icon" data-speed={speed} aria-hidden="true">
      <Stroke d={D.zap} size={12} />
      {speed === "ultrafast" ? <Stroke d={D.zap} size={12} /> : null}
    </span>
  );
}

export function ProductModelMenu({
  id,
  chat,
  onPatch,
  onClose,
  autoFocus,
  copy,
}: {
  id: string;
  chat: Chat;
  onPatch: (turn: Partial<Chat>) => void;
  onClose: () => void;
  autoFocus: boolean;
  copy: DemoData["copy"]["model"];
}) {
  const [agent, setAgent] = useState<AgentId | "favorites">(chat.agent);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const current = MODELS[chat.agent].find((model) => model.name === chat.model);
  const search = query.trim().toLowerCase();
  const matches = (
    agent === "favorites" ? FAVORITES : MODELS[agent].map((model) => ({ agent, model }))
  ).filter(({ model }) => model.name.toLowerCase().includes(search));
  const visible = expanded || search ? matches : matches.slice(0, MODEL_JUMP_COUNT);
  const canExpand = !search && matches.length > MODEL_JUMP_COUNT;

  const pick = ({ agent, model }: { agent: AgentId; model: Model }) => {
    const sameAgent = agent === chat.agent;
    onPatch({
      agent,
      model: model.name,
      effort: sameAgent && model.efforts.includes(chat.effort) ? chat.effort : model.effort,
      speed: sameAgent && chat.speed && model.speeds?.includes(chat.speed) ? chat.speed : undefined,
    });
    onClose();
  };

  const filter = (next: AgentId | "favorites") => {
    setAgent(next);
    setExpanded(false);
  };

  return (
    <div
      id={id}
      className="model-panel"
      role="group"
      aria-label={copy.model}
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
        const index = Number(event.key) - 1;
        const choice = index < MODEL_JUMP_COUNT ? visible[index] : undefined;
        if (!choice) return;
        event.preventDefault();
        pick(choice);
      }}
    >
      <label className="model-search">
        <Stroke d={D.search} size={16} />
        <input
          type="search"
          aria-label={copy.search}
          placeholder={copy.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoFocus={autoFocus}
        />
      </label>
      <div className="model-agents">
        <button
          type="button"
          className="model-favorites"
          aria-label={copy.favorites}
          title={copy.favorites}
          aria-pressed={agent === "favorites"}
          onClick={() => filter("favorites")}
        >
          <Stroke d={D.star} size={20} />
        </button>
        {BACKENDS.map((backend) => (
          <button
            key={backend.id}
            type="button"
            aria-label={backend.label}
            title={backend.label}
            aria-pressed={agent === backend.id}
            onClick={() => filter(backend.id)}
          >
            <AgentLogo backend={backend.id} size={21} />
          </button>
        ))}
      </div>
      <div className="model-options">
        {visible.map((choice, index) => {
          const { agent, model } = choice;
          const selected = agent === chat.agent && model === current;
          return (
            <button
              key={model.name}
              type="button"
              className="model-option"
              aria-pressed={selected}
              onClick={() => pick(choice)}
            >
              <AgentLogo backend={agent} size={16} />
              <span className="model-option-name">{model.name}</span>
              {selected ? <Stroke d={D.check} size={14} /> : null}
              {index < MODEL_JUMP_COUNT ? <kbd aria-hidden="true">⌘{index + 1}</kbd> : null}
            </button>
          );
        })}
        {canExpand ? (
          <button
            type="button"
            className="model-more"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? copy.showLess : copy.showMore}
          </button>
        ) : null}
        {visible.length === 0 ? (
          <p className="model-empty" role="status">
            {copy.noModels}
          </p>
        ) : null}
      </div>
      {current && current.efforts.length > 0 ? (
        <ReasoningControl
          choices={current.efforts}
          value={chat.effort}
          onPick={(effort) => onPatch({ effort })}
          copy={copy}
        />
      ) : null}
      {current?.speeds ? (
        <div className="model-footer">
          <div className="model-speeds" role="group" aria-label={copy.speed}>
            {current.speeds.map((speed) => (
              <button
                type="button"
                key={speed}
                aria-pressed={(chat.speed ?? "standard") === speed}
                onClick={() => onPatch({ speed })}
              >
                {speed === "standard" ? null : <ModelSpeedIcon speed={speed} />}
                {SPEED_LABELS[speed]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReasoningControl({
  choices,
  value,
  onPick,
  copy,
}: {
  choices: readonly string[];
  value: string;
  onPick: (effort: string) => void;
  copy: DemoData["copy"]["model"];
}) {
  const index = Math.max(0, choices.indexOf(value));
  const label = effortLabel(choices[index], copy.efforts);
  const progress = index / Math.max(1, choices.length - 1);

  return (
    <label className="model-reasoning">
      <span className="model-reasoning-label">
        <span>{copy.effort}</span>
        <strong aria-hidden="true">{label}</strong>
      </span>
      <span
        className="model-reasoning-track"
        style={
          { "--reasoning-progress": `calc(16px + (100% - 32px) * ${progress})` } as CSSProperties
        }
      >
        <span className="model-reasoning-stops" aria-hidden="true">
          {choices.map((choice) => (
            <i key={choice} />
          ))}
        </span>
        <input
          type="range"
          min={0}
          max={choices.length - 1}
          step={1}
          value={index}
          aria-label={copy.effort}
          aria-valuetext={label}
          onChange={(event) => onPick(choices[event.target.valueAsNumber])}
        />
      </span>
    </label>
  );
}
