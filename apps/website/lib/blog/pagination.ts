/**
 * [INPUT]: Pure pagination parameters (post lists, page numbers, query strings, and localized templates).
 * [OUTPUT]: Exports blog page size constants, page count, page slicing (Page 1 lead+grid vs Page 2+ grid), compact page rail tokens, and query-param parsing.
 * [POS]: Shared pagination logic for the static Blog hub index and its unit tests.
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

export function parseBlogPageParam(search: string, totalPages: number): number {
  const params = new URLSearchParams(search);
  const raw = params.get("page");
  if (!raw || !/^\d+$/.test(raw)) return 1;
  return clampBlogPage(Number(raw), totalPages);
}

export function formatBlogPageIndicator(
  template: string,
  page: number,
  totalPages: number,
): string {
  return template.replaceAll("{page}", String(page)).replaceAll("{total}", String(totalPages));
}
