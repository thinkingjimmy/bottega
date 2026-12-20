/**
 * [INPUT]: Uses locale and getBlogSlugs static params, localized post metadata, and BlogPostPageView.
 * [OUTPUT]: Statically renders localized MDX blog post pages across non-English locales.
 * [POS]: Canonical non-English /{locale}/blog/[slug]/ route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { notFound } from "next/navigation";
import { BlogPostPageView } from "@/components/blog/blog-post-page";
import { blogOpenGraphImage, getBlogSlugs, readBlogPost } from "@/lib/blog/posts";
import { getCatalog, parseLocale } from "@/lib/i18n";
import { buildMetadata } from "@/lib/i18n/metadata";

type Props = { params: Promise<{ locale: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => getBlogSlugs().map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale) return {};
  const catalog = getCatalog(locale);
  const post = readBlogPost(locale, values.slug);
  if (!post) return {};
  return buildMetadata({
    locale,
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

export default async function LocalizedBlogPostPage({ params }: Props) {
  const values = await params;
  const locale = parseLocale(values.locale);
  if (!locale || !getBlogSlugs().includes(values.slug)) notFound();
  return <BlogPostPageView locale={locale} slug={values.slug} />;
}
