/**
 * [INPUT]: Localized stamp text, the host receipt time and a collapse action.
 * [OUTPUT]: A blue double-ring ink stamp in the postcard's original action slot.
 * [POS]: Signed snooze letters in the owner's timeline.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  collapseNoteLabel,
  postalMark,
  postcardWaves,
  receiptDate,
} from "@t3tools/client-runtime/bottega/snooze-timeline";
import { useMessages } from "gt-react";
import { useId } from "react";
import styles from "./postcard.module.css";

export function ReceiptStamp({
  label,
  receivedAt,
  onCollapse,
}: {
  label: string;
  receivedAt: string;
  onCollapse: () => void;
}) {
  const m = useMessages();
  const id = useId();
  const short = label.length <= 4;
  return (
    <button
      type="button"
      className={styles.seal}
      aria-label={m(collapseNoteLabel)}
      aria-expanded="true"
      aria-description={label}
      onClick={onCollapse}
    >
      <svg viewBox="0 0 180 92" aria-hidden="true">
        <path
          className={styles.waves}
          d={postcardWaves}
          transform="translate(-83 24) scale(1.65)"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <defs>
          <path id={`${id}-top`} d="M23 45C25 7 155 7 157 45" />
          <path id={`${id}-bottom`} d="M17 46C20 92 160 92 163 46" />
          <path
            id={`${id}-star`}
            d="M0-6.7 1.9-2.1 6.7-2 3 1.1 4.2 6 0 3.3-4.2 6-3 1.1-6.7-2-1.9-2.1Z"
          />
          <filter id={`${id}-ink`} colorInterpolationFilters="sRGB">
            <feTurbulence
              type="fractalNoise"
              baseFrequency=".37 .51"
              numOctaves="3"
              seed="37"
              result="grain"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="grain"
              scale=".57"
              xChannelSelector="R"
              yChannelSelector="G"
              result="edge"
            />
            <feColorMatrix
              in="grain"
              type="matrix"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  3.6 0 0 0 -.63"
              result="pores"
            />
            <feComposite in="edge" in2="pores" operator="in" />
          </filter>
        </defs>
        <g filter={`url(#${id}-ink)`} fill="currentColor" opacity=".925" textAnchor="middle">
          <g stroke="currentColor" fill="none">
            <ellipse cx="90" cy="46" rx="86.5" ry="42.5" strokeWidth="3.7" />
            <ellipse cx="90" cy="46" rx="81.6" ry="38.2" strokeWidth="1.45" />
            <path d="M43 25.7H137M43 66.3H137" strokeWidth="1.65" />
          </g>
          <use href={`#${id}-star`} transform="translate(21 46)" />
          <use href={`#${id}-star`} transform="translate(159 46)" />
          <g className={styles.arc}>
            <text letterSpacing="1.7">
              <textPath href={`#${id}-top`} startOffset="50%">
                {postalMark}
              </textPath>
            </text>
            <text letterSpacing="1.15">
              <textPath href={`#${id}-bottom`} startOffset="50%">
                {receiptDate(receivedAt)}
              </textPath>
            </text>
          </g>
          <text
            className={styles.imprint}
            x={short ? 92 : 90.5}
            y="57"
            textLength={short ? 106 : 115}
            lengthAdjust="spacingAndGlyphs"
            letterSpacing={short ? 5.5 : 2.1}
          >
            {label}
          </text>
        </g>
      </svg>
    </button>
  );
}
