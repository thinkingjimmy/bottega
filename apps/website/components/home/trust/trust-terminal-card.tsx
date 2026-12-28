"use client";

/**
 * [INPUT]: Uses React state/refs, localized SiteCatalog trust showcase copy, shared Stroke icons, and TerminalFigure / TERMINAL_COMMANDS.
 * [OUTPUT]: Exports TrustTerminalCard: the porcelain architectural card housing the verification terminal, one-click clipboard copy button, and bundled-editor license note.
 * [POS]: Right-hand proof column inside homepage TrustSection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import type { SiteCatalog } from "@/lib/i18n";
import { D, Stroke } from "../../icons";
import { TERMINAL_COMMANDS, TerminalFigure } from "../figures/terminal-figure";

type TrustShowcaseCopy = SiteCatalog["home"]["trust"]["showcase"];

const COPY_RESET_MS = 1800;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when clipboard permissions are unavailable.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function TrustTerminalCard({ copy }: { copy: TrustShowcaseCopy }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    await copyText(TERMINAL_COMMANDS.join("\n"));
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopied(true);
    timerRef.current = setTimeout(() => setCopied(false), COPY_RESET_MS);
  };

  return (
    <article className="trust-card" aria-label={copy.ariaLabel}>
      <div className="trust-card-top">
        <h3 className="trust-card-title">{copy.cardTitle}</h3>
        <button
          type="button"
          className="trust-copy-btn"
          data-copied={copied || undefined}
          onClick={handleCopy}
        >
          <Stroke d={copied ? D.check : D.copy} size={13} width={copied ? 2.2 : 1.9} />
          <span>{copied ? copy.copied : copy.copyCommands}</span>
        </button>
      </div>

      <TerminalFigure copy={copy.terminal} />

      <p className="trust-license-note">{copy.steps.source.note}</p>
    </article>
  );
}
