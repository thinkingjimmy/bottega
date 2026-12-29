/**
 * [INPUT]: A highlighted word and the current workspace mode.
 * [OUTPUT]: Inline pencil underline and interactive desktop and phone pair.
 * [POS]: Headline objects shared by the homepage and All-in-one.
 * [PROTOCOL]: Update this header when making changes.
 */

export function HeroWord({ word, alternate = false }: { word: string; alternate?: boolean }) {
  return (
    <span className="hero-code-word" data-alt={alternate ? "true" : undefined}>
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
