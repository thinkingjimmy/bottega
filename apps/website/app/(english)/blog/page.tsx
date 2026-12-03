/**
 * [INPUT]: Uses the English catalog, canonical metadata, and BlogHubPageView.
 * [OUTPUT]: Statically renders the unprefixed English Blog hub page at /blog/.
 * [POS]: Canonical English and x-default Blog hub route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlogHubPageView } from "@/components/blog/blog-hub-page";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

const catalog = getCatalog("en");
export const metadata = buildMetadata({
  locale: "en",
  logicalPath: "/blog/",
  title: catalog.blog.metaTitle,
  description: catalog.blog.metaDescription,
  catalog,
});

export default function EnglishBlogHubPage() {
  return <BlogHubPageView locale="en" />;
}
