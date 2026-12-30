/**
 * [INPUT]: Headline fragments and the shared presentation opener.
 * [OUTPUT]: Ticket and slide links in the Remote Control headline.
 * [POS]: First section of the Remote Control feature.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import type { RemoteCopy } from "./presentation";

export function Intro({
  copy,
  open,
  action,
}: {
  copy: RemoteCopy;
  open: () => void;
  action: ReactNode;
}) {
  const [beforeTrain, train, beforeDeck, deck] = copy.headline;
  return (
    <section className="rc-intro" aria-labelledby="hero-title">
      <h1 className="hero-title" id="hero-title">
        <span className="hero-title-line">
          {beforeTrain}{" "}
          <a className="train-pass" href="#away" aria-label={copy.away.join(" ")}>
            <span className="pass-edge" aria-hidden="true" />
            <span className="pass-face" aria-hidden="true">
              <span className="rail-icon">
                <svg viewBox="0 0 24 24" fill="none">
                  <rect x="5" y="2.3" width="14" height="16.1" rx="3.9" fill="white" />
                  <path d="M7 6h10v5.3H7z" fill="#2464df" />
                  <path d="M9 4.2h6" stroke="#2464df" strokeWidth="1.3" strokeLinecap="round" />
                  <circle cx="8.5" cy="14.7" r="1.35" fill="#2761d3" />
                  <circle cx="15.5" cy="14.7" r="1.35" fill="#2761d3" />
                  <path
                    d="m8 18-2.4 3.3m10.4-3.3 2.4 3.3M8 20h8"
                    stroke="white"
                    strokeLinecap="round"
                    strokeWidth="1.8"
                  />
                </svg>
              </span>
              <span className="rail-lines">
                <i></i>
                <i></i>
              </span>
              <span className="stub">
                <i></i>
              </span>
            </span>
          </a>{" "}
          {train}
        </span>{" "}
        <span className="hero-title-line hero-title-line--second">
          {beforeDeck}{" "}
          <span className="rc-tail-keep">
            <span className="hero-code-word">
              <span>{deck}</span>
              <svg
                className="hero-code-stroke"
                viewBox="0 0 156 18"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M2 13.4 C 46 5.0, 108 4.8, 154 9.8"
                  stroke="currentColor"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <a className="slide-stack" href="#try" onClick={open} aria-label={copy.open}>
              <span aria-hidden="true" />
              <i aria-hidden="true" />
              <span className="tiny-slide" aria-hidden="true">
                <b />
                <em />
                <span>
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            </a>
          </span>
        </span>
      </h1>
      <p className="lede">
        <span className="long-intro">
          {copy.deck} <span className="second-line">{copy.connect}</span>
        </span>
        <span className="short-intro">{copy.mobileDeck}</span>
      </p>
      <div className="hero-actions">{action}</div>
    </section>
  );
}
