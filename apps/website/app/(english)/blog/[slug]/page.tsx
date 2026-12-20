/**
 * [INPUT]: Uses getBlogSlugs, readBlogPost, English catalog, canonical metadata, and BlogPostPageView.
 * [OUTPUT]: Statically renders all unprefixed English MDX blog post routes.
 * [POS]: Canonical English and x-default /blog/[slug]/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BlogPostPageView } from "@/components/blog/blog-post-page";
import { blogOpenGraphImage, getBlogSlugs, readBlogPost } from "@/lib/blog/posts";
import { getCatalog } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => getBlogSlugs().map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const catalog = getCatalog("en");
  const post = readBlogPost("en", (await params).slug);
  if (!post) return {};
  return buildMetadata({
    locale: "en",
    logicalPath: `/blog/${post.slug}/`,
    title: post.title,
    description: post.description,
    catalog,
    image: blogOpenGraphImage(post),
    article: {
      headline: post.title,
      datePublished: post.date,
      author: post.author,
      section: post.category,
    },
  });
}

export default async function EnglishBlogPostPage({ params }: Props) {
  return <BlogPostPageView locale="en" slug={(await params).slug} />;
}
