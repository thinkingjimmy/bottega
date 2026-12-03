/**
 * [INPUT]: Uses localized DemoData, the shared workspace, and Agent icons.
 * [OUTPUT]: Exports the localized Agent picker and capability matrix.
 * [POS]: Inert product illustrations for the first two Agents feature stories.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AgentId, DemoData } from "@/lib/agents";
import { ProductWindow } from "@/components/window/product-window";
import { AgentLogo } from "../icons";

const AGENTS: { id: AgentId; label: string }[] = [
  { id: "codex", label: "Codex" },
  { id: "claude", label: "Claude" },
  { id: "kimi", label: "Kimi" },
  { id: "opencode", label: "OpenCode" },
];

export function AgentPickerDemo({ demo }: { demo: DemoData }) {
  return (
    <figure className="afd-figure">
      <div
        className="afd-visual afd-visual--hero-window"
        role="img"
        aria-label={demo.copy.agentsVisual.pickerLabel}
        inert
      >
        <ProductWindow pinnedModelPicker surface="chat" demo={demo} />
      </div>
    </figure>
  );
}

function MatrixStatus({ value }: { value: string }) {
  return <span className="afd-status">{value}</span>;
}

export function ConversationMatrixDemo({ demo }: { demo: DemoData }) {
  const copy = demo.copy.agentsVisual;
  return (
    <figure className="afd-figure">
      <div className="afd-matrix-grid" role="img" aria-label={copy.matrixLabel} inert>
        <div className="afd-matrix-row afd-matrix-header">
          <span className="afd-matrix-label">{copy.capability}</span>
          {AGENTS.map((agent) => (
            <span className="afd-agent-column" key={agent.id}>
              <AgentLogo backend={agent.id} size={18} />
              {agent.label}
            </span>
          ))}
        </div>
        {copy.rows.map((row) => (
          <div className="afd-matrix-row" key={row.label}>
            <strong className="afd-matrix-label">{row.label}</strong>
            {row.values.map((value, index) => (
              <span className="afd-matrix-cell" key={`${row.label}-${AGENTS[index].id}`}>
                <MatrixStatus value={value} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </figure>
  );
}
