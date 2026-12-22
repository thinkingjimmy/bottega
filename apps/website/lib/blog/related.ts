/**
 * [INPUT]: Uses the current blog slug and the localized list of published blog post metadata.
 * [OUTPUT]: Exports resolveRelatedPosts for the full-width Keep reading band at the bottom of blog articles.
 * [POS]: Curated blog internal-linking authority connecting related articles across all five locales.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BlogPostMeta } from "./posts";

const RELATED_POST_SLUGS: Readonly<Record<string, readonly string[]>> = {
  "why-switching-agents-matters": [
    "why-multiple-ai-subscriptions",
    "why-all-in-one",
    "how-i-build-with-bottega",
  ],
  "why-multiple-ai-subscriptions": [
    "why-switching-agents-matters",
    "why-all-in-one",
    "how-i-build-with-bottega",
  ],
  "how-i-build-with-bottega": [
    "why-switching-agents-matters",
    "why-all-in-one",
    "why-multiple-ai-subscriptions",
  ],
  "why-all-in-one": [
    "why-switching-agents-matters",
    "why-multiple-ai-subscriptions",
    "how-i-build-with-bottega",
  ],
  "why-we-charge": ["why-i-built-bottega", "why-all-in-one", "why-multiple-ai-subscriptions"],
  "why-i-built-bottega": ["why-all-in-one", "why-we-charge", "how-i-build-with-bottega"],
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
