import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

/**
 * URL 与路径规范化公共工具
 *
 * Why: 站内存在 trailingSlash: "always" 约束与历史归档查询参数兼容需求，
 * 所有链接拼接必须经过本模块，防止出现双斜杠、缺少尾斜杠或路径比较失配。
 */

/**
 * 比较两个路径是否语义等价（忽略首尾斜杠与大小写）
 */
export function pathsEqual(path1: string, path2: string): boolean {
  const normalizedPath1 = path1.replace(/^\/|\/$/g, "").toLowerCase();
  const normalizedPath2 = path2.replace(/^\/|\/$/g, "").toLowerCase();
  return normalizedPath1 === normalizedPath2;
}

/**
 * 安全拼接 URL 片段并折叠连续斜杠
 */
export function joinUrl(...parts: string[]): string {
  const joined = parts.join("/");
  return joined.replace(/\/+/g, "/");
}

/**
 * 生成基于站点 BASE_URL 的站内路径
 */
export function url(path: string, baseUrl = import.meta.env.BASE_URL || "/"): string {
  return joinUrl("/", baseUrl, path);
}

/**
 * 根据文章 slug 生成标准文章详情页 URL（严格保留末尾斜杠）
 */
export function getPostUrlBySlug(slug: string): string {
  return url(`/posts/${slug}/`);
}

/**
 * 根据文章 slug 生成 Twikoo 评论路径
 *
 * Why: 线上 Twikoo 数据库（twikoo.rainafter.cn）以 `/posts/${slug}`（无末尾斜杠）
 * 作为评论索引键，必须与页面 URL 的 `trailingSlash: "always"` 区分，确保历史评论持续关联。
 */
export function getPostCommentPath(slug: string): string {
  return `/posts/${slug}`;
}

/**
 * 生成标签归档筛选 URL（格式 `/archive/?tag=...`）
 */
export function getTagUrl(tag: string): string {
  const trimmed = tag.trim();
  if (!trimmed) return url("/archive/");
  return url(`/archive/?tag=${encodeURIComponent(trimmed)}`);
}

/**
 * 生成分类归档筛选 URL（格式 `/archive/?category=...` 或 `/archive/?uncategorized=true`）
 */
export function getCategoryUrl(category: string | null | undefined): string {
  const trimmed = category?.trim() ?? "";
  if (!trimmed || trimmed.toLowerCase() === i18n(I18nKey.uncategorized).toLowerCase()) {
    return url("/archive/?uncategorized=true");
  }
  return url(`/archive/?category=${encodeURIComponent(trimmed)}`);
}

/**
 * 提取路径所在的目录前缀
 */
export function getDir(filePath: string): string {
  const lastSlashIndex = filePath.lastIndexOf("/");
  if (lastSlashIndex < 0) return "/";
  return filePath.substring(0, lastSlashIndex + 1);
}

/**
 * 将相对或绝对图片地址解析为绝对 URL（用于 OpenGraph / JSON-LD / Twitter Card）
 */
export function toAbsoluteUrl(input: string, siteOrigin: string | URL | undefined): string {
  if (/^https?:\/\//i.test(input)) return input;
  const origin = siteOrigin ? String(siteOrigin) : "https://www.rainafter.cn/";
  return new URL(url(input), origin).href;
}

/**
 * 提取站点裸域名（剥离前导 `www.`），用于友链卡片副标题展示
 */
export function extractDisplayHost(siteUrl: string): string {
  try {
    return new URL(siteUrl).hostname.replace(/^www\./, "");
  } catch {
    return siteUrl;
  }
}
