/**
 * [INPUT]: Pure pagination parameters (post lists, page numbers, route segments, and localized templates).
 * [OUTPUT]: Exports blog page size constants, page count, extra static page numbers, logical page paths, dynamic route segment/param helpers, shared hub metadata formatting, page slicing, and compact page rail tokens.
 * [POS]: Shared pagination logic for the static /blog/ and /blog/page/[page]/ routes and unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

export const BLOG_FIRST_PAGE_SIZE = 7;
export const BLOG_PAGE_SIZE = 9;

type BlogPageToken = number | "ellipsis";

type BlogPageSlice<T> = {
  page: number;
  totalPages: number;
  lead: T | null;
  grid: readonly T[];
};

export function countBlogPages(totalPosts: number): number {
  if (totalPosts <= BLOG_FIRST_PAGE_SIZE) return 1;
  return 1 + Math.ceil((totalPosts - BLOG_FIRST_PAGE_SIZE) / BLOG_PAGE_SIZE);
}

/** Static route numbers for /blog/page/[page]/ (page 1 is canonical at /blog/). */
export function getBlogExtraPageNumbers(totalPosts: number): number[] {
  const totalPages = countBlogPages(totalPosts);
  if (totalPages <= 1) return [];
  return Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
}

export function blogPageLogicalPath(page: number): string {
  const safePage = Number.isFinite(page) ? Math.floor(page) : 1;
  return safePage <= 1 ? "/blog/" : `/blog/page/${safePage}/`;
}

export function parseBlogPageSegment(raw: string, totalPages: number): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 2 || parsed > totalPages) return null;
  return parsed;
}

export type BlogRouteTarget = { kind: "post"; slug: string } | { kind: "page"; page: number };

export function parseBlogRouteSegments(
  segments: readonly string[],
  slugs: readonly string[],
): BlogRouteTarget | null {
  if (segments.length === 1) {
    const slug = segments[0];
    return slug && slugs.includes(slug) ? { kind: "post", slug } : null;
  }
  if (segments.length === 2 && segments[0] === "page") {
    const page = parseBlogPageSegment(segments[1] ?? "", countBlogPages(slugs.length));
    return page ? { kind: "page", page } : null;
  }
  return null;
}

export function buildBlogDynamicParams(slugs: readonly string[]): Array<{ slug: string[] }> {
  return [
    ...slugs.map((slug) => ({ slug: [slug] })),
    ...getBlogExtraPageNumbers(slugs.length).map((page) => ({ slug: ["page", String(page)] })),
  ];
}

function clampBlogPage(page: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.floor(page), 1), safeTotal);
}

export function sliceBlogPage<T>(posts: readonly T[], requestedPage: number): BlogPageSlice<T> {
  const totalPages = countBlogPages(posts.length);
  const page = clampBlogPage(requestedPage, totalPages);

  if (page === 1) {
    return {
      page,
      totalPages,
      lead: posts[0] ?? null,
      grid: posts.slice(1, BLOG_FIRST_PAGE_SIZE),
    };
  }

  const start = BLOG_FIRST_PAGE_SIZE + (page - 2) * BLOG_PAGE_SIZE;
  return {
    page,
    totalPages,
    lead: null,
    grid: posts.slice(start, start + BLOG_PAGE_SIZE),
  };
}

export function buildBlogPageTokens(currentPage: number, totalPages: number): BlogPageToken[] {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const page = clampBlogPage(currentPage, safeTotal);

  if (safeTotal <= 5) {
    return Array.from({ length: safeTotal }, (_, index) => index + 1);
  }
  if (page <= 3) {
    return [1, 2, 3, 4, "ellipsis", safeTotal];
  }
  if (page >= safeTotal - 2) {
    return [1, "ellipsis", safeTotal - 3, safeTotal - 2, safeTotal - 1, safeTotal];
  }
  return [1, "ellipsis", page - 1, page, page + 1, "ellipsis", safeTotal];
}

export function formatBlogPageIndicator(
  template: string,
  page: number,
  totalPages: number,
): string {
  return template.replaceAll("{page}", String(page)).replaceAll("{total}", String(totalPages));
}

export function resolveBlogHubMetadata(
  copy: {
    metaTitle: string;
    metaDescription: string;
    pagination: { pageTitle: string; pageDescription: string };
  },
  page: number,
  totalPages: number,
): { title: string; description: string } {
  if (page <= 1) {
    return { title: copy.metaTitle, description: copy.metaDescription };
  }
  return {
    title: formatBlogPageIndicator(copy.pagination.pageTitle, page, totalPages),
    description: formatBlogPageIndicator(copy.pagination.pageDescription, page, totalPages),
  };
}
