/**
 * [INPUT]: Pure blog post summaries, optional explicit frontmatter topic and pinned fields, and category strings.
 * [OUTPUT]: Exports canonical BLOG_TOPICS, BlogTopic, validation, topic inference, pinned and chronological sorting, filtering, and active topic lookup.
 * [POS]: Shared topic taxonomy and ordering boundary consumed by blog loaders, pagination, routes, sitemap, and audits.
 * [PROTOCOL]: Update this header when making changes.
 */

export const BLOG_TOPICS = ["workflow", "philosophy"] as const;
export type BlogTopic = (typeof BLOG_TOPICS)[number];

export type BlogTopicCounts = Readonly<Partial<Record<BlogTopic, number>>>;

const WORKFLOW_CATEGORY_RE = /workflow|工作流|ワークフロー|flujo/i;

export function isBlogTopic(value: string): value is BlogTopic {
  return (BLOG_TOPICS as readonly string[]).includes(value);
}

export function inferBlogTopic(explicitTopic: string | undefined, category: string): BlogTopic {
  const normalized = explicitTopic?.trim().toLowerCase();
  if (normalized && isBlogTopic(normalized)) return normalized;
  if (WORKFLOW_CATEGORY_RE.test(category)) return "workflow";
  return "philosophy";
}

type SortableBlogPost = {
  slug?: string;
  date: string;
  pinned?: boolean;
};

export function sortBlogPosts<T extends SortableBlogPost>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => {
    const pinnedDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinnedDiff !== 0) return pinnedDiff;

    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    return (a.slug ?? "").localeCompare(b.slug ?? "");
  });
}

export function filterPostsByTopic<T extends SortableBlogPost & { topic: BlogTopic }>(
  posts: readonly T[],
  topic?: BlogTopic,
): T[] {
  return sortBlogPosts(topic ? posts.filter((post) => post.topic === topic) : posts);
}

export function countPostsByTopic<T extends { topic: BlogTopic }>(
  posts: readonly T[],
): Record<BlogTopic, number> {
  const counts: Record<BlogTopic, number> = { workflow: 0, philosophy: 0 };
  for (const post of posts) counts[post.topic] += 1;
  return counts;
}

export function getActiveBlogTopics<T extends { topic: BlogTopic }>(
  posts: readonly T[],
): BlogTopic[] {
  const counts = countPostsByTopic(posts);
  return BLOG_TOPICS.filter((topic) => counts[topic] > 0);
}
