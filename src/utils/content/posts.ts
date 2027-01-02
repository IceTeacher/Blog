import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import type { ArchivePostItem } from "@utils/content/archive";
import { getCategoryUrl } from "@utils/url/links";

/**
 * 含上下篇导航信息的增强文章条目
 *
 * Why: 避免在运行时直接修改 Astro Content Layer 返回的只读 `entry.data`，
 * 通过不可变包装结构向上游页面提供 `prevSlug` / `nextSlug`，保证纯函数语义与类型安全。
 */
export interface EnrichedPost {
  entry: CollectionEntry<"posts">;
  slug: string;
  prevSlug?: string;
  prevTitle?: string;
  nextSlug?: string;
  nextTitle?: string;
}

export interface TagSummary {
  name: string;
  count: number;
}

export interface CategorySummary {
  name: string;
  count: number;
  url: string;
}

async function getVisiblePosts(): Promise<CollectionEntry<"posts">[]> {
  const allPosts = await getCollection("posts", ({ data }) => {
    return import.meta.env.PROD ? data.draft !== true : true;
  });

  return allPosts.toSorted((a, b) => b.data.published.getTime() - a.data.published.getTime());
}

/**
 * 获取按发布时间倒序排列的文章列表，并计算相邻上下篇引用
 */
export async function getSortedPosts(): Promise<EnrichedPost[]> {
  const sorted = await getVisiblePosts();

  return sorted.map((entry, idx) => {
    const newer = idx > 0 ? sorted[idx - 1] : undefined;
    const older = idx < sorted.length - 1 ? sorted[idx + 1] : undefined;
    return {
      entry,
      slug: entry.id,
      nextSlug: newer?.id,
      nextTitle: newer?.data.title,
      prevSlug: older?.id,
      prevTitle: older?.data.title,
    };
  });
}

/**
 * 获取供归档页使用的精简文章清单（不含正文 body，减小序列化体积）
 */
export async function getArchivePostsList(): Promise<ArchivePostItem[]> {
  const sorted = await getVisiblePosts();
  return sorted.map((post) => ({
    slug: post.id,
    title: post.data.title,
    tags: post.data.tags ?? [],
    category: post.data.category ?? null,
    published: post.data.published,
  }));
}

/**
 * 统计所有标签及其文章数量，按字母顺序排列
 */
export async function getTagList(): Promise<TagSummary[]> {
  const posts = await getVisiblePosts();
  const countMap = new Map<string, number>();

  for (const post of posts) {
    for (const rawTag of post.data.tags ?? []) {
      const tag = rawTag.trim();
      if (!tag) continue;
      countMap.set(tag, (countMap.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(countMap.entries())
    .toSorted(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map(([name, count]) => ({ name, count }));
}

/**
 * 统计所有分类及其文章数量（空分类归入「未分类」），按字母顺序排列
 */
export async function getCategoryList(): Promise<CategorySummary[]> {
  const posts = await getVisiblePosts();
  const countMap = new Map<string, number>();
  const uncategorizedLabel = i18n(I18nKey.uncategorized);

  for (const post of posts) {
    const raw = post.data.category;
    const name = raw && raw.trim() !== "" ? raw.trim() : uncategorizedLabel;
    countMap.set(name, (countMap.get(name) ?? 0) + 1);
  }

  return Array.from(countMap.entries())
    .toSorted(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map(([name, count]) => ({
      name,
      count,
      url: getCategoryUrl(name),
    }));
}
