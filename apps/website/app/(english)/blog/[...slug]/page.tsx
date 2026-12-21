/**
 * [INPUT]: Uses getBlogSlugs, buildBlogDynamicParams, buildBlogRouteMetadata, and BlogRoutePageView.
 * [OUTPUT]: Statically renders all unprefixed English MDX blog posts (/blog/[slug]/) and paginated hub pages (/blog/page/[n]/).
 * [POS]: Canonical English and x-default dynamic Blog route.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import { BlogRoutePageView, buildBlogRouteMetadata } from "@/components/blog/blog-route";
import { buildBlogDynamicParams } from "@/lib/blog/pagination";
import { getBlogSlugs } from "@/lib/blog/posts";

type Props = { params: Promise<{ slug: string[] }> };

export const dynamicParams = false;
export const generateStaticParams = () => buildBlogDynamicParams(getBlogSlugs());

export async function generateMetadata({ params }: Props) {
  return buildBlogRouteMetadata("en", (await params).slug);
}

export default async function EnglishBlogRoutePage({ params }: Props) {
  return <BlogRoutePageView locale="en" segments={(await params).slug} />;
}
