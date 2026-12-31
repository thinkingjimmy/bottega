/**
 * [INPUT]: Uses the current blog slug and the localized list of published blog post metadata.
 * [OUTPUT]: Exports resolveRelatedPosts for the full-width Keep reading band at the bottom of blog articles.
 * [POS]: Curated blog internal-linking authority connecting related articles across all five locales.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BlogPostMeta } from "./posts";

const RELATED_POST_SLUGS: Readonly<Record<string, readonly string[]>> = {
  "disable-t3-code-telemetry": [
    "why-i-built-bottega",
    "why-we-charge",
    "open-source-gui-claude-code-codex",
  ],
  "claude-code-visual-ui-review": [
    "how-i-build-with-bottega",
    "use-claude-code-and-codex-together",
    "open-source-gui-claude-code-codex",
  ],
  "use-claude-code-and-codex-together": [
    "why-switching-agents-matters",
    "claude-code-visual-ui-review",
    "why-multiple-ai-subscriptions",
  ],
  "open-source-gui-claude-code-codex": [
    "use-claude-code-and-codex-together",
    "claude-code-visual-ui-review",
    "disable-t3-code-telemetry",
  ],
  "why-switching-agents-matters": [
    "use-claude-code-and-codex-together",
    "why-multiple-ai-subscriptions",
    "why-all-in-one",
  ],
  "why-multiple-ai-subscriptions": [
    "use-claude-code-and-codex-together",
    "why-switching-agents-matters",
    "how-i-build-with-bottega",
  ],
  "how-i-build-with-bottega": [
    "claude-code-visual-ui-review",
    "use-claude-code-and-codex-together",
    "why-all-in-one",
  ],
  "why-all-in-one": [
    "open-source-gui-claude-code-codex",
    "claude-code-visual-ui-review",
    "how-i-build-with-bottega",
  ],
  "why-we-charge": [
    "disable-t3-code-telemetry",
    "why-i-built-bottega",
    "open-source-gui-claude-code-codex",
  ],
  "why-i-built-bottega": ["disable-t3-code-telemetry", "why-we-charge", "why-all-in-one"],
};

export function resolveRelatedPosts<T extends Pick<BlogPostMeta, "slug">>(
  currentSlug: string,
  posts: readonly T[],
  limit = 3,
): T[] {
  const bySlug = new Map(posts.map((post) => [post.slug, post]));
  const picked: T[] = [];
  const seen = new Set<string>([currentSlug]);

  for (const candidateSlug of RELATED_POST_SLUGS[currentSlug] ?? []) {
    if (picked.length >= limit) break;
    if (seen.has(candidateSlug)) continue;
    const match = bySlug.get(candidateSlug);
    if (!match) continue;
    picked.push(match);
    seen.add(candidateSlug);
  }

  for (const post of posts) {
    if (picked.length >= limit) break;
    if (seen.has(post.slug)) continue;
    picked.push(post);
    seen.add(post.slug);
  }

  return picked;
}
