/**
 * [INPUT]: A selected wake time and the pending menu request's completion callback.
 * [OUTPUT]: A confirmed time and trimmed letter, or null on cancel.
 * [POS]: The final step of a snooze with a note. Drafts live only in this dialog.
 * [PROTOCOL]: Update this header when making changes.
 */
import { calendarDay } from "@t3tools/client-runtime/bottega/snooze-timeline";
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { MAX_SNOOZE_NOTE_LENGTH } from "@t3tools/contracts/bottega";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { SendIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { SnoozeChoice } from "~/components/customSnoozeDialogStore";
import { Button } from "~/components/ui/button";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { Postcard } from "./Postcard";
import styles from "./postcard.module.css";

export function SnoozeLetterDialog({
  snoozedUntil,
  timestampFormat,
  onFinish,
}: {
  readonly snoozedUntil: string;
  readonly timestampFormat: TimestampFormat;
  readonly onFinish: (choice: SnoozeChoice | null) => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const now = new Date(`${useNowMinute()}:00Z`);
  const delivery = isIndefiniteSnooze(snoozedUntil) ? null : snoozedUntil;
  const when = new Date(snoozedUntil);
  const expired = useDeadlinePassed(delivery ? when.getTime() : null);
  const days = calendarDay(when) - calendarDay(now);
  const date = when.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(when.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
  const greeting =
    !delivery || days === 0
      ? gt`To my future self`
      : days === 1
        ? gt`To myself tomorrow`
        : gt`To myself on ${{ date }}`;
  const label = !delivery
    ? gt`On wake`
    : days === 0
      ? gt`Arrives today`
      : days === 1
        ? gt`Arrives tomorrow`
        : gt`Arrives ${{ date }}`;
  const snoozeNote = text.trim();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onFinish(null);
      }}
    >
      <DialogPopup initialFocus={input} showCloseButton={false} bottomStickOnMobile={false}>
        <form
          className={`${styles.sheet} ${styles.writer}`}
          onSubmit={(event) => {
            event.preventDefault();
            if (snoozeNote && when.getTime() > Date.now()) onFinish({ snoozedUntil, snoozeNote });
          }}
        >
          <Postcard
            delivery={delivery}
            timestampFormat={timestampFormat}
            label={label}
            action={
              <Button size="sm-pill" type="submit" disabled={!snoozeNote || expired}>
                <SendIcon aria-hidden />
                {gt({ context: "verb, mails a snooze letter" })`Send`}
              </Button>
            }
          >
            <DialogTitle>{greeting}</DialogTitle>
            <textarea
              className={styles.message}
              ref={input}
              value={text}
              aria-label={gt`Note to show when this thread wakes`}
              aria-keyshortcuts="Meta+Enter Control+Enter"
              placeholder={gt`Write a note to yourself…`}
              rows={3}
              maxLength={MAX_SNOOZE_NOTE_LENGTH}
              onChange={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (
                  !event.nativeEvent.isComposing &&
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey)
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            {expired ? (
              <p
                role="alert"
                className="mt-2 text-xs text-destructive-foreground"
              >{gt`That snooze time has passed. Choose another time.`}</p>
            ) : null}
          </Postcard>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm-pill"
            aria-label={gt({ context: "button, closes the dialog" })`Close`}
            onClick={() => onFinish(null)}
          >
            <XIcon aria-hidden />
          </Button>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
