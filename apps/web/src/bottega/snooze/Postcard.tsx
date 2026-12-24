/**
 * [INPUT]: A delivery time, local time format, letter content and stub action.
 * [OUTPUT]: Shared perforated stationery for composing and receiving a snooze letter.
 * [POS]: Web snooze dialogs and the conversation footer.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatShortTimestamp } from "~/timestampFormat";
import styles from "./postcard.module.css";

function ClockMark() {
  return (
    <svg
      className={styles.sunmark}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="2.15"
      strokeLinecap="round"
    >
      {Array.from({ length: 12 }, (_, index) => (
        <g key={index} transform={`rotate(${index * 30} 22 22)`}>
          <path d="M22 5.5v4" />
          <circle cx="22" cy="2" r="1.1" fill="currentColor" stroke="none" />
        </g>
      ))}
      <circle cx="22" cy="22" r="9.6" />
      <path d="M22 16.7V22l4.2 2.8" />
    </svg>
  );
}

export function Postcard({
  children,
  compact = false,
  stamp,
  delivery,
  label,
  timestampFormat,
  action,
  stubProps,
}: {
  readonly children: ReactNode;
  readonly compact?: boolean;
  readonly stamp?: ReactNode;
  readonly delivery: string | null;
  readonly label: string;
  readonly timestampFormat: TimestampFormat;
  readonly action: ReactNode;
  readonly stubProps?: ComponentProps<"div">;
}) {
  const locale = useFormattingLocale();
  const gt = useGT();
  const time = delivery ? formatShortTimestamp(delivery, timestampFormat, locale) : gt`Manual`;
  const date = delivery
    ? new Date(delivery).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        weekday: "short",
      })
    : gt`Indefinitely`;
  return (
    <div className={styles.ticket} data-compact={compact || undefined}>
      <div className={`${styles.leaf} ${styles.main}`}>
        <div className={styles.frame}>
          {children}
          <footer className={styles.sign}>
            <span className={styles.signature} aria-hidden="true" />
            {compact ? action : stamp}
          </footer>
        </div>
      </div>
      {!compact && (
        <div className={`${styles.leaf} ${styles.stub}`} {...stubProps}>
          <div className={styles.frame}>
            <div>
              <div className={styles.status}>{label}</div>
              <div className={styles.moment}>
                <strong data-long={time.length > 5 || undefined}>{time}</strong>
                <ClockMark />
              </div>
              <span className={styles.date}>{date}</span>
            </div>
            {action}
          </div>
        </div>
      )}
    </div>
  );
}
