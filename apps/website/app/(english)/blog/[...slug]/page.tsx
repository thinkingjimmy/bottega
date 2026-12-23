/**
 * [INPUT]: Uses getBlogStaticParams, buildBlogRouteMetadata, and BlogRoutePageView.
 * [OUTPUT]: Statically renders all unprefixed English MDX blog posts (/blog/[slug]/), topic hubs (/blog/topic/[topic]/), and paginated hub pages.
 * [POS]: Canonical English and x-default dynamic Blog route.
 * [PROTOCOL]: Update this header when making changes.
 */

import "@/app/styles/routes/blog-post.css";
import {
  BlogRoutePageView,
  buildBlogRouteMetadata,
  getBlogStaticParams,
} from "@/components/blog/blog-route";

type Props = { params: Promise<{ slug: string[] }> };

export const dynamicParams = false;
export const generateStaticParams = () => getBlogStaticParams();

export async function generateMetadata({ params }: Props) {
  return buildBlogRouteMetadata("en", (await params).slug);
}

export default async function EnglishBlogRoutePage({ params }: Props) {
  return <BlogRoutePageView locale="en" segments={(await params).slug} />;
}
