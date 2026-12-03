/**
 * [INPUT]: A group label, row count, stable option, and permission-checked board actions.
 * [OUTPUT]: The lane heading, seeded add button, inline rename, and color picker.
 * [POS]: Edits select-option metadata independently of the stored group value.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useRef, useState } from "react";
import { Check, Pencil, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/overlays/dropdown-menu";
import { useBaseText, useWriteErrorText } from "../../i18n/translate";
import { tones, type Tone, type OptionPatch } from "./board";

export function LaneHeader({
  label,
  count,
  tone,
  color,
  change,
  add,
}: {
  label: string;
  count: number;
  tone: Tone;
  color: string | undefined;
  change: ((patch: OptionPatch) => Promise<void>) | undefined;
  add: (() => void) | undefined;
}) {
  const t = useBaseText();
  const errorText = useWriteErrorText();
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  function cancel(restoreFocus: boolean) {
    setDraft(undefined);
    setError("");
    if (restoreFocus) trigger.current?.focus();
  }
  async function save(patch: OptionPatch, restoreFocus = false) {
    if (!change || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await change(patch);
      setDraft(undefined);
      if (restoreFocus && document.activeElement === input.current) trigger.current?.focus();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function finish(restoreFocus = false) {
    const value = draft?.trim();
    if (!value || value === label) {
      cancel(restoreFocus);
      return;
    }
    void save({ label: value }, restoreFocus);
  }
  function rename() {
    setError("");
    setDraft(label);
  }
  const dot = <span className="board-dot" data-tone={tone} aria-hidden />;
  return (
    <>
      <header className="kanban-heading">
        {change ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                ref={trigger}
                type="button"
                className="board-dot-action"
                aria-label={t("optionsFor", { name: label })}
                aria-busy={busy || undefined}
              >
                {dot}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-40"
              onCloseAutoFocus={(event) => {
                if (input.current) {
                  event.preventDefault();
                  input.current.focus();
                  input.current.select();
                }
              }}
            >
              <DropdownMenuItem disabled={busy} onSelect={rename}>
                <Pencil size={14} />
                {t("renameGroup")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t("groupColor")}</DropdownMenuLabel>
              <DropdownMenuItem disabled={busy} onSelect={() => void save({ color: null })}>
                {t("automatic")}
                {!color ? <Check className="ms-auto" size={14} /> : null}
              </DropdownMenuItem>
              {tones.map((choice) => (
                <DropdownMenuItem
                  key={choice}
                  disabled={busy}
                  onSelect={() => void save({ color: choice })}
                >
                  <span className="board-dot" data-tone={choice} />
                  {t(`tone_${choice}`)}
                  {choice === color ? <Check className="ms-auto" size={14} /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="board-dot-static">{dot}</span>
        )}
        {draft !== undefined && change ? (
          <input
            ref={input}
            autoFocus
            className="board-rename"
            aria-label={t("renameGroup")}
            value={draft}
            readOnly={busy}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={(event) => {
              if (event.relatedTarget !== trigger.current && !saving.current) finish();
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                finish(true);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                cancel(true);
              }
            }}
          />
        ) : (
          <h3 onDoubleClick={change ? rename : undefined}>{label}</h3>
        )}
        <span className="board-count">{count}</span>
        {add ? (
          <button
            type="button"
            className="board-add"
            aria-label={t("addCardTo", { lane: label })}
            onClick={add}
          >
            <Plus size={15} aria-hidden />
          </button>
        ) : null}
      </header>
      {error ? (
        <p role="alert" className="feedback error">
          {error}
        </p>
      ) : null}
    </>
  );
}
