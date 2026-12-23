/**
 * [INPUT]: A delivered snooze letter, its wake time and the thread's visit action.
 * [OUTPUT]: A dated postcard with an expandable note and a removable receipt.
 * [POS]: Replaces the plain wake line at the end of the conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { SnoozeLetter } from "@t3tools/contracts/bottega";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverTrigger, PopoverPopup } from "~/components/ui/popover";
import { useClientSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { observeResize } from "~/lib/observeResize";
import { calendarDay, Postcard } from "./Postcard";
import styles from "./postcard.module.css";

const POSTMARK_INSCRIPTION = "BOTTEGA POST · ".repeat(2);

function Postmark({ sent, received }: { readonly sent: Date; readonly received: Date }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const id = useId();
  const date = sent.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();
  const time = sent.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Popover>
      <PopoverTrigger aria-label={gt`View mailing and delivery times`}>
        <svg className={styles.postmark} viewBox="18 0 101 48" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="1.05" strokeLinecap="round">
            {[15, 21, 27, 33].map((y) => (
              <path key={y} d={`M4 ${y} q6 -4 12 0 t12 0 t12 0 t12 0 t12 0`} />
            ))}
          </g>
          <g transform="translate(94,24)">
            <circle r="21" stroke="currentColor" strokeWidth="1.05" />
            <circle r="13.8" stroke="currentColor" strokeWidth=".85" />
            <defs>
              <path id={id} d="M0 -17.2 A17.2 17.2 0 1 1 -.01 -17.2" />
            </defs>
            <text fill="currentColor" fontSize="4" fontWeight="600" letterSpacing="1.05">
              <textPath href={`#${id}`} startOffset="1%">
                {POSTMARK_INSCRIPTION}
              </textPath>
            </text>
            <text y="-1.6" textAnchor="middle" fill="currentColor" fontSize="5.8" fontWeight="600">
              {date}
            </text>
            <text y="6" textAnchor="middle" fill="currentColor" fontSize="6.5" fontWeight="600">
              {time}
            </text>
          </g>
        </svg>
      </PopoverTrigger>
      <PopoverPopup side="top" className="w-fit">
        <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
          <dt className="text-muted-foreground">{gt`Mailed`}</dt>
          <dd>{format.format(sent)}</dd>
          <dt className="text-muted-foreground">{gt`Delivered`}</dt>
          <dd>{format.format(received)}</dd>
        </dl>
      </PopoverPopup>
    </Popover>
  );
}

function Note({ text }: { readonly text: string }) {
  const gt = useGT();
  const id = useId();
  const note = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Observe text wrapping as the timeline changes width.
  useEffect(() => {
    const node = note.current;
    if (!node) return;
    return observeResize(node, () => {
      const line = Number.parseFloat(getComputedStyle(node).lineHeight);
      setLong(node.scrollHeight > Math.ceil(line * 4));
    });
  }, []);
  return (
    <>
      <p ref={note} id={id} className={styles.note} data-expanded={expanded} dir="auto">
        {text}
      </p>
      {long ? (
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? gt`Show less` : gt`Show more`}
          <ChevronDownIcon aria-hidden />
        </Button>
      ) : null}
    </>
  );
}

type Pull = { id: number; vertical: boolean; start: number; distance: number };

export function SnoozeLetterNotice({
  letter,
  wokeAt,
  onAcknowledge,
}: {
  readonly letter: SnoozeLetter;
  readonly wokeAt: string;
  readonly onAcknowledge: () => Promise<boolean>;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const sent = new Date(letter.sentAt);
  const received = new Date(wokeAt);
  const days = calendarDay(received) - calendarDay(sent);
  const hours = Math.floor((received.getTime() - sent.getTime()) / 3_600_000);
  const date = sent.toLocaleDateString(locale, { month: "short", day: "numeric" });
  const elapsed = new Intl.RelativeTimeFormat(locale).format(-hours, "hour");
  const title =
    days === 1
      ? gt`From you yesterday`
      : days !== 0
        ? gt`A letter from ${{ date }}`
        : hours > 0
          ? gt`From you ${{ elapsed }}`
          : gt`From you a moment ago`;
  const stub = useRef<HTMLDivElement>(null);
  const pull = useRef<Pull | null>(null);
  const tearing = useRef(false);
  const [receipt, setReceipt] = useState<"open" | "undo" | "saving">("open");
  // Keep the original thread's visit action when navigation ends the undo window early.
  const pending = useRef<typeof onAcknowledge | null>(null);
  const restore = () => {
    pending.current = null;
    tearing.current = false;
    setReceipt("open");
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Navigation can interrupt the animation before the undo timer starts.
  useEffect(
    () => () => {
      void pending.current?.();
    },
    [],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The receipt becomes final when the undo window expires.
  useEffect(() => {
    if (receipt !== "undo") return;
    const timer = window.setTimeout(() => {
      const visit = pending.current;
      if (!visit) return;
      pending.current = null;
      setReceipt("saving");
      void visit().then((saved) => {
        if (!saved) restore();
      });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [receipt, restore]);
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const detach = (from = "none") => {
    const node = stub.current;
    if (!node || tearing.current) return;
    tearing.current = true;
    pending.current = onAcknowledge;
    if (reducedMotion() || !node.animate) {
      setReceipt("undo");
      return;
    }
    const vertical = node.offsetTop > 0;
    const duration = from === "none" ? 213 : 155;
    const away = vertical ? "translateY(21px) rotate(4deg)" : "translateX(23px) rotate(7deg)";
    const rip = node.animate(
      [
        { transform: from, opacity: 1 },
        { transform: away, opacity: 0 },
      ],
      { duration, easing: "ease-in", fill: "forwards" },
    );
    node.previousElementSibling?.animate(
      [{ opacity: 1 }, { opacity: 0, transform: "translateY(5px)" }],
      { duration: 105, delay: duration - 105, fill: "forwards" },
    );
    rip.onfinish = () => {
      if (stub.current === node) setReceipt("undo");
    };
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const drag = pull.current;
    if (!drag || event.pointerId !== drag.id) return;
    pull.current = null;
    const node = event.currentTarget;
    const from = node.style.transform;
    node.style.transform = "";
    if (event.type === "pointerup" && drag.distance >= 32) detach(from || "none");
    else if (from && !reducedMotion())
      node.animate([{ transform: from }, { transform: "none" }], {
        duration: 215,
        easing: "ease-out",
      });
  };
  return (
    <div className="mx-auto w-full min-w-0 max-w-(--chat-content-max-width) px-1 pb-2">
      {receipt !== "open" ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          {gt`Letter put away`}
          {receipt === "undo" ? (
            <Button variant="link" size="xs" onClick={restore}>{gt`Undo`}</Button>
          ) : null}
        </div>
      ) : (
        <article className={`${styles.sheet} ${styles.received}`} aria-label={title}>
          <Postcard
            delivery={wokeAt}
            timestampFormat={timestampFormat}
            label={gt`Back in your inbox`}
            stamp={<Postmark sent={sent} received={received} />}
            action={
              <Button size="sm-pill" onClick={() => detach()}>
                <CheckIcon aria-hidden />
                {gt`Got it`}
              </Button>
            }
            stubProps={{
              ref: stub,
              onPointerDown: (event) => {
                if (
                  !event.isPrimary ||
                  event.button !== 0 ||
                  (event.target as Element).closest("button") ||
                  tearing.current
                )
                  return;
                const node = event.currentTarget;
                const vertical = node.offsetTop > 0;
                node.setPointerCapture(event.pointerId);
                pull.current = {
                  id: event.pointerId,
                  vertical,
                  start: vertical ? event.clientY : event.clientX,
                  distance: 0,
                };
              },
              onPointerMove: (event) => {
                const drag = pull.current;
                if (!drag || drag.id !== event.pointerId) return;
                const distance = Math.max(
                  0,
                  (drag.vertical ? event.clientY : event.clientX) - drag.start,
                );
                drag.distance = distance;
                if (reducedMotion()) return;
                const shift = (drag.vertical ? 12 : 17) * (1 - Math.exp(-distance / 38));
                const tilt = Math.min(distance / 33, 1) * (drag.vertical ? 1.3 : 3.4);
                event.currentTarget.style.transform = `translate${drag.vertical ? "Y" : "X"}(${shift}px) rotate(${tilt}deg)`;
              },
              onPointerCancel: release,
              onLostPointerCapture: release,
              onPointerUp: release,
            }}
          >
            <h2>{title}</h2>
            <Note text={letter.text} />
          </Postcard>
        </article>
      )}
    </div>
  );
}
