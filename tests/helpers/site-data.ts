/**
 * 测试共享只读站点数据助手（Single Source of Truth）
 *
 * Why:
 * 1. 单元测试与 Playwright E2E 不得硬编码友链总数、文章总数、分页篇数、站点标题或统计 ID 等易变配置/内容快照，
 *    否则增删友链、发布新文章或调整站点配置都会导致测试假阴性失败。
 * 2. 本模块直接从 `src/config/*`、`src/config/site/metadata.ts`、`astro.config.ts` 与 `src/content/posts/` 动态派生预期值，
 *    与 Astro 生产构建逻辑（过滤 `draft: true`、按 `published` 倒序、按 `PAGE_SIZE` 分页）保持严格同源。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { friendLinks, siteExchangeProfile } from "@config/navigation/friends";
import { licenseConfig } from "@config/content/license";
import { profileConfig } from "@config/site/profile";
import { PAGE_SIZE } from "@config/content/posts";
import { siteConfig } from "@config/site/metadata";
import { resolveAnalyticsConfig } from "@modules/analytics/config";

export { friendLinks, licenseConfig, PAGE_SIZE, profileConfig, siteConfig, siteExchangeProfile };

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HELPERS_DIR, "../..");
export const POSTS_DIR = path.join(REPO_ROOT, "src/content/posts");

export interface PublishedPostMeta {
  readonly filePath: string;
  readonly relativePath: string;
  readonly title: string;
  readonly published: Date;
  readonly category: string | null;
  readonly image: string;
  readonly body: string;
}

/**
 * 从 `astro.config.ts` 读取站点根地址，保证 canonical 等断言与构建配置同源
 */
function resolveSiteOrigin(): string {
  const astroConfigPath = path.join(REPO_ROOT, "astro.config.ts");
  try {
    const source = fs.readFileSync(astroConfigPath, "utf8");
    const matched = source.match(/\bsite\s*:\s*["']([^"']+)["']/);
    if (matched?.[1]) {
      return new URL("/", matched[1]).href;
    }
  } catch {
    // 回退至友链互换信息中的站点地址
  }
  return new URL("/", siteExchangeProfile.siteurl).href;
}

export const SITE_ORIGIN = resolveSiteOrigin();

/**
 * 生产构建统计解析配置（与当前进程注入的 `PUBLIC_*` 变量同源）
 */
export const defaultProdAnalytics = resolveAnalyticsConfig({
  PROD: true,
  PUBLIC_ANALYTICS_ENABLE: process.env.PUBLIC_ANALYTICS_ENABLE,
  PUBLIC_UMAMI_SCRIPT_URL: process.env.PUBLIC_UMAMI_SCRIPT_URL,
  PUBLIC_UMAMI_WEBSITE_ID: process.env.PUBLIC_UMAMI_WEBSITE_ID,
});

function stripYamlQuotes(raw: string): string {
  const trimmed = raw.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseFrontmatterField(frontmatter: string, key: string): string | undefined {
  const regex = new RegExp(`^${key}\\s*:\\s*(.*)$`, "m");
  const matched = frontmatter.match(regex);
  if (!matched?.[1]) return undefined;
  return stripYamlQuotes(matched[1]);
}

function collectMarkdownFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath));
    } else if (entry.name.endsWith(".md")) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * 扫描 `src/content/posts/` 返回所有已发布文章（`draft !== true`），按 `published` 倒序排列
 */
export function getPublishedPosts(): PublishedPostMeta[] {
  const posts: PublishedPostMeta[] = [];

  for (const filePath of collectMarkdownFiles(POSTS_DIR)) {
    const content = fs.readFileSync(filePath, "utf8");
    const matched = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!matched) continue;

    const frontmatter = matched[1] ?? "";
    const body = matched[2] ?? "";
    const draftRaw = parseFrontmatterField(frontmatter, "draft")?.toLowerCase();
    if (draftRaw === "true") continue;

    const title = parseFrontmatterField(frontmatter, "title") ?? "";
    const publishedRaw = parseFrontmatterField(frontmatter, "published") ?? "";
    const published = new Date(publishedRaw);
    if (!title || Number.isNaN(published.getTime())) continue;

    const categoryRaw = parseFrontmatterField(frontmatter, "category") ?? "";
    const image = parseFrontmatterField(frontmatter, "image") ?? "";

    posts.push({
      filePath,
      relativePath: path.relative(POSTS_DIR, filePath),
      title,
      published,
      category: categoryRaw || null,
      image,
      body,
    });
  }

  return posts.toSorted((a, b) => b.published.getTime() - a.published.getTime());
}

/**
 * 计算分页列表第 `pageNum` 页（从 1 开始）在生产构建下的预期文章数
 */
export function getExpectedPageCount(pageNum: number, pageSize = PAGE_SIZE): number {
  const total = getPublishedPosts().length;
  const remaining = total - (pageNum - 1) * pageSize;
  return Math.max(0, Math.min(pageSize, remaining));
}

/**
 * 计算分页列表在生产构建下的预期总页数
 */
export function getExpectedTotalPages(pageSize = PAGE_SIZE): number {
  const total = getPublishedPosts().length;
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * 统计所有非空分类及其已发布文章数
 */
export function getCategoryCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const post of getPublishedPosts()) {
    if (!post.category) continue;
    counts.set(post.category, (counts.get(post.category) ?? 0) + 1);
  }
  return counts;
}

/**
 * 按正文模式查找第一篇命中的已发布文章（用于定位含 `<video>`、`:::poem`、多图等特性文章）
 */
export function findPublishedPostByBody(
  pattern: RegExp,
  extraFilter?: (post: PublishedPostMeta) => boolean,
): PublishedPostMeta | undefined {
  return getPublishedPosts().find((post) => pattern.test(post.body) && (extraFilter ? extraFilter(post) : true));
}

/**
 * 统计正文中的外链图片数量（区分 Markdown 图片与原生 HTML `<img>`）
 */
export function countExternalImagesInBody(body: string): { markdown: number; html: number; total: number } {
  const markdown = (body.match(/!\[[^\]]*\]\(https?:\/\/[^)]+\)/g) ?? []).length;
  const html = (body.match(/<img\b[^>]*\bsrc=["']https?:\/\/[^"']+["']/gi) ?? []).length;
  return { markdown, html, total: markdown + html };
}

/**
 * 转义正则表达式特殊字符，便于基于动态配置标题构造安全匹配
 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
