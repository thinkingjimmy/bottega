/**
 * [INPUT]: Pure blog post summaries, optional explicit frontmatter topic/pinned/seriesOrder fields, and category strings.
 * [OUTPUT]: Exports canonical BLOG_TOPICS, BlogTopic, validation, topic inference, pinning/series-aware sorting, filtering, and active topic lookup.
 * [POS]: Shared topic taxonomy and ordering boundary consumed by blog loaders, pagination, routes, sitemap, and audits.
 * [PROTOCOL]: Update this header when making changes.
 */

export const BLOG_TOPICS = ["craft", "workflow", "philosophy"] as const;
export type BlogTopic = (typeof BLOG_TOPICS)[number];

export type BlogTopicCounts = Readonly<Partial<Record<BlogTopic, number>>>;

const WORKFLOW_CATEGORY_RE = /workflow|工作流|ワークフロー|flujo/i;
const CRAFT_CATEGORY_RE = /craft|guide|design|设计|用法|デザイン|diseño|guía/i;

export function isBlogTopic(value: string): value is BlogTopic {
  return (BLOG_TOPICS as readonly string[]).includes(value);
}

export function inferBlogTopic(explicitTopic: string | undefined, category: string): BlogTopic {
  const normalized = explicitTopic?.trim().toLowerCase();
  if (normalized && isBlogTopic(normalized)) return normalized;
  if (CRAFT_CATEGORY_RE.test(category)) return "craft";
  if (WORKFLOW_CATEGORY_RE.test(category)) return "workflow";
  return "philosophy";
}

type SortableBlogPost = {
  slug?: string;
  date: string;
  pinned?: boolean;
  seriesOrder?: number;
};

export function sortBlogPosts<T extends SortableBlogPost>(
  posts: readonly T[],
  topic?: BlogTopic,
  options?: { readonly ignorePinned?: boolean },
): T[] {
  return [...posts].sort((a, b) => {
    if (!options?.ignorePinned) {
      const pinnedDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinnedDiff !== 0) return pinnedDiff;
    }

    if (topic === "craft") {
      const aHasOrder = typeof a.seriesOrder === "number";
      const bHasOrder = typeof b.seriesOrder === "number";
      if (aHasOrder && bHasOrder && a.seriesOrder !== b.seriesOrder) {
        return a.seriesOrder! - b.seriesOrder!;
      }
      if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
    }

    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    return (a.slug ?? "").localeCompare(b.slug ?? "");
  });
}

export function filterPostsByTopic<T extends SortableBlogPost & { topic: BlogTopic }>(
  posts: readonly T[],
  topic?: BlogTopic,
): T[] {
  if (!topic) return sortBlogPosts(posts);
  return sortBlogPosts(
    posts.filter((post) => post.topic === topic),
    topic,
  );
}

export function countPostsByTopic<T extends { topic: BlogTopic }>(
  posts: readonly T[],
): Record<BlogTopic, number> {
  const counts: Record<BlogTopic, number> = { craft: 0, workflow: 0, philosophy: 0 };
  for (const post of posts) counts[post.topic] += 1;
  return counts;
}

export function getActiveBlogTopics<T extends { topic: BlogTopic }>(
  posts: readonly T[],
): BlogTopic[] {
  const counts = countPostsByTopic(posts);
  return BLOG_TOPICS.filter((topic) => counts[topic] > 0);
}
