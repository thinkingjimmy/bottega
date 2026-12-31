/**
 * [INPUT]: Localized heading text and an optional phrase to emphasize.
 * [OUTPUT]: The original text with a serif accent and a short pen stroke.
 * [POS]: Shared by the homepage section headings, including the closing download band.
 * [PROTOCOL]: Update this header when making changes.
 */

export function SectionAccent({
  children,
  phrase = children,
}: {
  children: string;
  phrase?: string;
}) {
  const start = children.indexOf(phrase);
  if (!phrase || start < 0) return children;

  return (
    <>
      {children.slice(0, start)}
      <span className="home-section-accent">
        {phrase}
        <svg viewBox="0 0 160 18" preserveAspectRatio="none" fill="none" role="presentation">
          <path
            d="M2 15C39 7 106 2 157 7C136 7 113 10 91 14"
            stroke="currentColor"
            strokeWidth="3.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {children.slice(start + phrase.length)}
    </>
  );
}
