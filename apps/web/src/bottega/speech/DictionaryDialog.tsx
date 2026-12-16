/**
 * [INPUT]: Personal or scoped speech vocabulary and its save callback.
 * [OUTPUT]: A Manage button, a dialog for words, and an anchored alias editor.
 * [POS]: Shared presentation for the local and environment dictionaries in voice Settings.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SpeechCustomWords } from "@t3tools/contracts/speech";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { Fragment, useId, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import {
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

const MAX_WORDS = 100;
const MAX_ALIASES = 8;
const MAX_LENGTH = 50;

const normalizeWord = (word: string) => word.replace(/\s+/g, " ").trim().normalize("NFC");
const spelling = (word: string) => normalizeWord(word).toLocaleLowerCase();

function submitOnEnter(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
  if (
    event.key !== "Enter" ||
    event.shiftKey ||
    event.nativeEvent.isComposing ||
    event.keyCode === 229
  )
    return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

function DictionaryHint({ id, error, children }: { id: string; error: boolean; children: string }) {
  return (
    <p
      id={id}
      aria-live="polite"
      className={cn(
        "min-h-4 text-xs leading-normal wrap-anywhere",
        error ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

function AliasEditor({
  entry,
  spellings,
  busy,
  onSave,
}: {
  entry: SpeechCustomWords[number];
  spellings: ReadonlySet<string>;
  busy: boolean;
  onSave: (alias: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const field = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const alias = normalizeWord(draft);
  const issue =
    entry.aliases.length >= MAX_ALIASES
      ? gt`This word already has 8 aliases.`
      : alias.length > MAX_LENGTH
        ? gt`An alias can have up to 50 characters.`
        : spellings.has(spelling(alias))
          ? gt`This spelling is already saved.`
          : null;
  const error = failed ? gt`Could not save the dictionary. Try again.` : issue;
  const canAdd = !busy && !issue && alias.length > 0;

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setDraft("");
      setFailed(false);
    }
  };
  const add = async () => {
    if (!canAdd) return;
    setSaving(true);
    const saved = await onSave(alias);
    setSaving(false);
    if (saved) changeOpen(false);
    else setFailed(true);
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        aria-label={gt`Add an alias for ${{ term: entry.term }}`}
        render={<Button type="button" size="sm" variant="ghost-muted" disabled={busy} />}
      >
        <T>Alias</T>
      </PopoverTrigger>
      <PopoverPopup align="end" sideOffset={6} padding="compact" width="md" initialFocus={field}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <PopoverTitle className="min-w-0">
            <T>Add alias</T>
            <span className="ms-1 font-normal text-muted-foreground wrap-anywhere">
              · <bdi dir={textDirection(entry.term)}>{entry.term}</bdi>
            </span>
          </PopoverTitle>
          <PopoverClose
            aria-label={gt({ context: "button, closes the dialog" })`Close`}
            render={<Button type="button" size="icon-xs" variant="ghost-muted" />}
          >
            <XIcon />
          </PopoverClose>
        </div>
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <div className="flex items-start gap-2">
            <Input
              ref={field}
              dir="auto"
              size="sm"
              value={draft}
              disabled={busy}
              aria-label={gt`Alias for ${{ term: entry.term }}`}
              aria-invalid={error !== null}
              aria-describedby={hintId}
              placeholder={gt`Misspelling`}
              onChange={(event) => {
                setDraft(event.target.value);
                setFailed(false);
              }}
              onKeyDown={submitOnEnter}
            />
            <Button type="submit" size="sm" disabled={!canAdd}>
              {saving ? gt`Saving…` : failed ? gt`Retry` : gt`Add`}
            </Button>
          </div>
          <DictionaryHint id={hintId} error={error !== null}>
            {error ?? gt`Up to 8 aliases per word.`}
          </DictionaryHint>
        </form>
      </PopoverPopup>
    </Popover>
  );
}

export function DictionaryDialog({
  title,
  description,
  words,
  readOnlyMessage,
  onSave,
}: {
  title: string;
  description: string;
  words: SpeechCustomWords;
  readOnlyMessage?: string | undefined;
  onSave: (words: SpeechCustomWords) => Promise<boolean>;
}) {
  const gt = useGT();
  const fieldId = useId();
  const termInputRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const listTitleId = useId();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState<"term" | "alias" | "remove" | null>(null);
  const saveInFlight = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);
  const busy = saving !== null;
  const spellings = new Set(words.flatMap(({ term, aliases }) => [term, ...aliases].map(spelling)));
  const entered = draft
    .split(/[,，\n]/)
    .map(normalizeWord)
    .filter(Boolean);
  const seen = new Set(spellings);
  const newTerms = entered.filter((term) => {
    const key = spelling(term);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const duplicates = entered.length - newTerms.length;
  const issue = newTerms.some((term) => term.length > MAX_LENGTH)
    ? gt`A word or phrase can have up to 50 characters.`
    : words.length + newTerms.length > MAX_WORDS
      ? gt`This dictionary can hold up to 100 words.`
      : null;
  const duplicateHint = duplicates
    ? newTerms.length > 0
      ? gt`${{ duplicates }} already saved · ${{ available: newTerms.length }} to add`
      : entered.length === 1
        ? gt`“${{ term: entered[0] ?? "" }}” is already in this dictionary.`
        : gt`These words are already in this dictionary.`
    : null;
  const saveError = gt`Could not save the dictionary. Try again.`;
  const error = saveFailed ? saveError : issue;
  const canAdd = !busy && !readOnlyMessage && !issue && newTerms.length > 0;

  const save = async (next: SpeechCustomWords, kind: NonNullable<typeof saving>) => {
    if (saveInFlight.current || readOnlyMessage) return false;
    saveInFlight.current = true;
    setSaving(kind);
    let saved: boolean;
    try {
      saved = await onSave(next);
    } catch {
      saved = false;
    }
    saveInFlight.current = false;
    setSaving(null);
    return saved;
  };
  const addTerms = async () => {
    if (!canAdd) return;
    const saved = await save(
      [...words, ...newTerms.map((term) => ({ term, aliases: [] }))],
      "term",
    );
    setSaveFailed(!saved);
    if (saved) {
      setDraft("");
      requestAnimationFrame(() => termInputRef.current?.focus());
    }
  };
  const removeTerm = async (term: string) => {
    setRemoveFailed(false);
    const saved = await save(
      words.filter((entry) => entry.term !== term),
      "remove",
    );
    setRemoveFailed(!saved);
  };

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          setDraft("");
          setSaveFailed(false);
          setRemoveFailed(false);
        }
      }}
    >
      <DialogTrigger
        aria-label={gt`Manage ${{ dictionary: title }}`}
        render={<Button type="button" size="sm" variant="outline" />}
      >
        <T>Manage</T>
      </DialogTrigger>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle className="me-8">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {readOnlyMessage ? (
            <p role="status" className="text-sm text-muted-foreground">
              {readOnlyMessage}
            </p>
          ) : (
            <form
              className="space-y-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                void addTerms();
              }}
            >
              <label htmlFor={fieldId} className="block font-medium text-sm">
                <T>New word or phrase</T>
              </label>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 [&_textarea]:placeholder-shown:whitespace-nowrap">
                  <Textarea
                    ref={termInputRef}
                    id={fieldId}
                    dir="auto"
                    rows={1}
                    maxLength={5_100}
                    size="sm"
                    disabled={busy}
                    value={draft}
                    placeholder={gt`Add words, separated by commas`}
                    aria-invalid={error !== null || (duplicates > 0 && newTerms.length === 0)}
                    aria-describedby={hintId}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      setSaveFailed(false);
                    }}
                    onKeyDown={submitOnEnter}
                  />
                </div>
                <Button type="submit" size="sm" disabled={!canAdd}>
                  {saving === "term" ? gt`Saving…` : saveFailed ? gt`Retry` : gt`Add`}
                </Button>
              </div>
              <DictionaryHint id={hintId} error={Boolean(error || duplicateHint)}>
                {error ??
                  duplicateHint ??
                  gt`Separate words with commas or new lines. Use up to 50 characters per word.`}
              </DictionaryHint>
            </form>
          )}
          {words.length === 0 ? (
            <p className="py-2 text-center text-sm text-muted-foreground">
              <T>No words yet</T>
            </p>
          ) : (
            <section>
              <h3 id={listTitleId} className="mb-1 font-medium text-xs text-muted-foreground">
                <T>Saved words</T>
              </h3>
              <ul aria-labelledby={listTitleId} className="divide-y divide-border/60">
                {words.map((entry) => (
                  <li key={entry.term} className="flex min-h-10 items-center gap-1.5 py-1">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm wrap-anywhere">
                        <bdi dir={textDirection(entry.term)}>{entry.term}</bdi>
                      </p>
                      {entry.aliases.length > 0 ? (
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          ←{" "}
                          {entry.aliases.map((alias, index) => (
                            <Fragment key={alias}>
                              {index > 0 ? ", " : null}
                              <bdi dir={textDirection(alias)}>{alias}</bdi>
                            </Fragment>
                          ))}
                        </p>
                      ) : null}
                    </div>
                    {readOnlyMessage ? null : (
                      <>
                        <AliasEditor
                          entry={entry}
                          spellings={spellings}
                          busy={busy}
                          onSave={(alias) =>
                            save(
                              words.map((word) =>
                                word.term === entry.term
                                  ? { ...word, aliases: [...word.aliases, alias] }
                                  : word,
                              ),
                              "alias",
                            )
                          }
                        />
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost-muted"
                          disabled={busy}
                          aria-label={gt`Remove ${{ term: entry.term }}`}
                          onClick={() => void removeTerm(entry.term)}
                        >
                          <XIcon />
                        </Button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {removeFailed ? (
            <p role="alert" className="text-xs text-destructive">
              {saveError}
            </p>
          ) : null}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
