/**
 * [INPUT]: Uses a localized sentence, Bottega email addresses and the public repository.
 * [OUTPUT]: Links email addresses and the issue tracker in contact instructions.
 * [POS]: Shared inline text renderer for the legal pages and pricing.
 * [PROTOCOL]: Update this header when making changes.
 */

import { REPO } from "@/lib/release";

export function LegalText({ text }: { text: string }) {
  if (!text.includes("@getbottega.app")) return text;

  return text.split(/([a-z0-9._%+-]+@getbottega\.app|GitHub)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part === "GitHub") {
      return (
        <a key={index} href={`${REPO}/issues`}>
          {part}
        </a>
      );
    }
    return (
      <a className="legal-email-link" href={`mailto:${part}`} key={index}>
        {part}
      </a>
    );
  });
}
