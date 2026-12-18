/**
 * [INPUT]: Receives a plain legal copy string that may include a Bottega domain email address
 * [OUTPUT]: Exports LegalText, rendering any @getbottega.app email inline as a clickable mailto link
 * [POS]: Shared inline text renderer for TermsPageView and PrivacyPageView across all five locales
 * [PROTOCOL]: Update this header when making changes.
 */

const BOTTEGA_EMAIL_PATTERN = /([a-z0-9._%+-]+@getbottega\.app)/g;

export function LegalText({ text }: { text: string }) {
  const parts = text.split(BOTTEGA_EMAIL_PATTERN);
  if (parts.length === 1) return text;

  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <a
        href={`mailto:${part}`}
        key={`${part}-${index}`}
        style={{
          color: "var(--ink)",
          textDecoration: "underline",
          textUnderlineOffset: 3,
        }}
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}
