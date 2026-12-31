/**
 * [INPUT]: A highlighted word and the current workspace mode.
 * [OUTPUT]: Brush lettering for “build”, a pencil underline and an interactive desktop and phone pair.
 * [POS]: Headline objects shared by the homepage and All-in-one.
 * [PROTOCOL]: Update this header when making changes.
 */

// The brush and first letter follow the Bottega wordmark. Keep the word in the heading text.
export function BuildWordmark({ word }: { word: string }) {
  if (word !== "build") return word;

  return (
    <>
      <span className="sr-only">{word}</span>
      <svg
        className="hero-build-mark"
        viewBox="0 -27 284 124"
        fill="currentColor"
        role="presentation"
      >
        <g transform="translate(43 8) rotate(21)" opacity="0.6">
          <path d="M-10 0L-13 -23Q-12 -28 -7 -28H-5L-2 -16L0 -28H8Q14 -28 13 -21L10 0Z" />
          <path d="M-10 5H10L7 34H-7Z" />
        </g>
        <path
          fillRule="evenodd"
          d="M0 4L21 0V33C25 27 32 24 40 24C58 24 72 38 72 59.5C72 81.7 57.2 96 36 96S0 82 0 60Z M36 42C26.6 42 21 49 21 60S26.6 78 36 78S51 71 51 60S45.4 42 36 42Z"
        />
        <path d="M79 26H100V63Q100 78 113 78Q127 78 127 61V26H148V94H128V85Q120 96 104 96Q79 96 79 68Z" />
        <path d="M157 26H178V94H157Z M167.5 -4C174.4 -4 179.5 1 179.5 7.7S174.4 19.4 167.5 19.4S155.5 14.4 155.5 7.7S160.6 -4 167.5 -4Z" />
        <path d="M187 4L208 0V94H187Z" />
        <path
          transform="translate(286 0) scale(-1 1)"
          fillRule="evenodd"
          d="M0 0L21 4V33C25 27 32 24 40 24C58 24 72 38 72 59.5C72 81.7 57.2 96 36 96S0 82 0 60Z M36 42C26.6 42 21 49 21 60S26.6 78 36 78S51 71 51 60S45.4 42 36 42Z"
        />
      </svg>
    </>
  );
}

export function HeroWord({ word }: { word: string }) {
  return (
    <span className="hero-code-word">
      <span>{word}</span>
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
  );
}

export function HeroDevices({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="hero-duo-btn"
      data-mode={active ? "anywhere" : "all-in-one"}
      data-markdown-ignore="true"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="hero-duo-mac" aria-hidden="true">
        <span className="hero-duo-mac-head">
          <i className="hero-dot hero-dot--red" />
          <i className="hero-dot hero-dot--amber" />
          <i className="hero-dot hero-dot--green" />
        </span>
        <span className="hero-duo-mac-body">
          <span className="hero-duo-mac-sidebar">
            <i className="hero-duo-line hero-duo-line--strong" />
            <i className="hero-duo-line" />
            <i className="hero-duo-line" />
          </span>
          <span className="hero-duo-mac-canvas">
            <i className="hero-duo-bar" />
            <span className="hero-duo-tiles">
              <i className="hero-duo-tile hero-duo-tile--tint" />
              <i className="hero-duo-tile" />
            </span>
          </span>
        </span>
      </span>
      <span className="hero-duo-phone" aria-hidden="true">
        <span className="hero-duo-phone-screen">
          <i className="hero-duo-phone-pill" />
          <span className="hero-duo-phone-map">
            <i className="hero-duo-phone-route" />
          </span>
          <i className="hero-duo-phone-foot" />
        </span>
      </span>
    </button>
  );
}
