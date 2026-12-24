/**
 * [INPUT]: A pending delivery or an archived receipt in the owner's timeline.
 * [OUTPUT]: A tear-off action, a stamped postcard or a compact, expandable note.
 * [POS]: Private timeline row outside the chat transcript.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  acknowledgeLetterLabel,
  expandNoteLabel,
  letterDeliveryLabel,
  letterTimes,
  letterTitle,
  shortenLetterLabel,
  showLetterLabel,
  POSTCARD_STUB_MIN_WIDTH,
  receivedLabel,
} from "@t3tools/client-runtime/bottega/snooze-timeline";
import { useGT, useMessages } from "gt-react";
import { AlarmClockIcon, CheckIcon, ChevronDownIcon, MailOpenIcon } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverTrigger, PopoverPopup } from "~/components/ui/popover";
import { useClientSettings } from "~/hooks/useSettings";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { formatShortTimestamp } from "~/timestampFormat";
import { Postcard } from "./Postcard";
import { ReceiptStamp } from "./ReceiptStamp";
import type { SnoozeRow } from "./useSnoozeRows";
import styles from "./postcard.module.css";

const POSTMARK_INSCRIPTION = "BOTTEGA POST · ".repeat(2);

function Postmark({
  sent,
  delivered,
  receivedAt,
  clock,
}: {
  readonly sent: Date;
  readonly delivered: Date;
  readonly receivedAt: string | null;
  readonly clock: string | null;
}) {
  const m = useMessages();
  const gt = useGT();
  const locale = useFormattingLocale();
  const id = useId();
  const deliveryLabel = clock ? m(letterDeliveryLabel(clock)) : undefined;
  const date = sent.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();
  const time = sent.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return (
    <Popover>
      <PopoverTrigger
        aria-label={gt`View mailing and delivery times`}
        aria-description={deliveryLabel}
      >
        {clock ? (
          <>
            <AlarmClockIcon aria-hidden size={15} />
            {deliveryLabel}
          </>
        ) : (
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
              <text
                y="-1.6"
                textAnchor="middle"
                fill="currentColor"
                fontSize="5.8"
                fontWeight="600"
              >
                {date}
              </text>
              <text y="6" textAnchor="middle" fill="currentColor" fontSize="6.5" fontWeight="600">
                {time}
              </text>
            </g>
          </svg>
        )}
      </PopoverTrigger>
      <PopoverPopup side={clock ? "bottom" : "top"} align="end" touchBackdrop className="w-fit">
        <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
          {letterTimes(sent, delivered, receivedAt, locale, m).map(({ label, time }) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{time}</dd>
            </Fragment>
          ))}
        </dl>
      </PopoverPopup>
    </Popover>
  );
}

function Note({ text, lines }: { readonly text: string; readonly lines: number }) {
  const m = useMessages();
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
      setLong(node.scrollHeight > Math.ceil(line * lines));
    });
  }, [lines]);
  return (
    <>
      <p
        ref={note}
        id={id}
        className={styles.note}
        data-expanded={expanded}
        style={{ maxHeight: expanded ? undefined : `${lines}lh` }}
        dir="auto"
      >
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
          {m(expanded ? shortenLetterLabel : showLetterLabel)}
          <ChevronDownIcon aria-hidden />
        </Button>
      ) : null}
    </>
  );
}

type Pull = { id: number; start: number; distance: number };

export function SnoozeLetterNotice(props: SnoozeRow["postcard"]) {
  const { letter, wokeAt } = props;
  const signed = "receivedAt" in props;
  const view = useOwnerWindow();
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const label = m(receivedLabel).toLocaleUpperCase(locale);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const sent = new Date(letter.sentAt);
  const delivered = new Date(wokeAt);
  const title = m(letterTitle(sent, delivered, locale));
  const [compact, setCompact] = useState(false);
  function measure(node: HTMLElement | null) {
    if (!node) return;
    setCompact(node.clientWidth < POSTCARD_STUB_MIN_WIDTH);
    return observeResize(node, ([entry]) => {
      if (entry) setCompact(entry.contentRect.width < POSTCARD_STUB_MIN_WIDTH);
    });
  }
  const stub = useRef<HTMLDivElement>(null);
  const pull = useRef<Pull | null>(null);
  const tearing = useRef(false);
  const [deliveredHere, setDeliveredHere] = useState(!signed);
  const [folded, setFolded] = useState<boolean | null>(null);
  const [manualAt, setManualAt] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<"open" | "undo" | "saving">("open");
  // Keep the original thread's visit action when navigation ends the undo window early.
  const pending = useRef<(() => Promise<boolean>) | null>(null);
  const restore = () => {
    pending.current = null;
    tearing.current = false;
    setFolded(null);
    setManualAt(null);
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
    // A reply can commit this receipt during the undo window.
    if (signed) {
      pending.current = null;
      return;
    }
    if (receipt !== "undo") return;
    const timer = view.setTimeout(() => {
      const visit = pending.current;
      if (!visit) return;
      pending.current = null;
      setReceipt("saving");
      void visit().then((saved) => {
        if (!saved) restore();
      });
    }, 4000);
    return () => view.clearTimeout(timer);
  }, [receipt, restore, signed, view]);
  const reducedMotion = () => view.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const detach = (from = "none") => {
    const node = stub.current;
    if (tearing.current || signed) return;
    tearing.current = true;
    pending.current = props.onAcknowledge;
    setManualAt(new Date().toISOString());
    if (!node || reducedMotion() || !node.animate) {
      setReceipt("undo");
      return;
    }
    const duration = from === "none" ? 213 : 155;
    const away = "translateX(23px) rotate(7deg)";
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
    rip.onfinish = rip.oncancel = () => {
      if (pending.current) setReceipt("undo");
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
  const stamped = signed || receipt !== "open";
  const receivedAt = signed ? props.receivedAt : manualAt;
  const postmark = (
    <Postmark
      sent={sent}
      delivered={delivered}
      receivedAt={receivedAt}
      clock={compact ? formatShortTimestamp(wokeAt, timestampFormat, locale) : null}
    />
  );
  const stamping = signed && deliveredHere && props.openOnReceipt && folded === null && !manualAt;
  const collapsed =
    folded ?? (receipt !== "open" || (signed && (!props.openOnReceipt || manualAt !== null)));
  return (
    <div className="mx-auto w-full min-w-0 max-w-(--chat-content-max-width) px-1">
      {collapsed ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <button
            type="button"
            className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:text-foreground"
            aria-label={m(expandNoteLabel)}
            aria-expanded="false"
            onClick={() => setFolded(false)}
          >
            <MailOpenIcon className="size-4 shrink-0" aria-hidden />
            <span className="truncate">
              {title} · <bdi>{letter.text}</bdi>
            </span>
            <span className="h-px min-w-1 flex-1 bg-border" />
            <span className="-rotate-6 shrink-0 whitespace-nowrap rounded-sm border border-current px-1.5 py-px text-3xs font-semibold tracking-wide text-info">
              {label}
            </span>
            <ChevronDownIcon className="size-4 shrink-0" aria-hidden />
          </button>
          {!signed && receipt === "undo" ? (
            <Button variant="link" size="xs" onClick={restore}>{gt`Undo`}</Button>
          ) : null}
        </div>
      ) : (
        <article
          ref={measure}
          className={`${styles.sheet} ${styles.received}`}
          aria-label={title}
          data-signed={stamped || undefined}
          data-stamping={stamping || undefined}
          onAnimationEnd={stamping ? () => setDeliveredHere(false) : undefined}
        >
          <Postcard
            compact={compact}
            delivery={wokeAt}
            timestampFormat={timestampFormat}
            label={gt`Back in your inbox`}
            stamp={compact ? null : postmark}
            action={
              <div className={styles.action}>
                <Button size="sm-pill" inert={stamped} onClick={() => detach()}>
                  <CheckIcon aria-hidden />
                  {m(acknowledgeLetterLabel)}
                </Button>
                {stamped ? (
                  <ReceiptStamp
                    label={label}
                    receivedAt={receivedAt ?? wokeAt}
                    onCollapse={() => setFolded(true)}
                  />
                ) : null}
              </div>
            }
            stubProps={
              stamped
                ? {}
                : {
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
                      node.setPointerCapture(event.pointerId);
                      pull.current = {
                        id: event.pointerId,
                        start: event.clientX,
                        distance: 0,
                      };
                    },
                    onPointerMove: (event) => {
                      const drag = pull.current;
                      if (!drag || drag.id !== event.pointerId) return;
                      const distance = Math.max(0, event.clientX - drag.start);
                      drag.distance = distance;
                      if (reducedMotion()) return;
                      const shift = 17 * (1 - Math.exp(-distance / 38));
                      const tilt = Math.min(distance / 33, 1) * 3.4;
                      event.currentTarget.style.transform = `translateX(${shift}px) rotate(${tilt}deg)`;
                    },
                    onPointerCancel: release,
                    onLostPointerCapture: release,
                    onPointerUp: release,
                  }
            }
          >
            <header className={styles.heading}>
              <h2>{title}</h2>
              {compact && postmark}
            </header>
            <Note text={letter.text} lines={compact ? 3 : 4} />
          </Postcard>
        </article>
      )}
    </div>
  );
}
