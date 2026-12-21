/**
 * 归档筛选与年份分组纯函数模块
 *
 * Why: 归档逻辑同时被 SSG 归档页、客户端渐进筛选岛与单元测试使用，
 * 保持纯函数无 Astro 运行时依赖，便于 100% 单元测试覆盖。
 */

export interface ArchivePostItem {
  slug: string;
  title: string;
  tags: string[];
  category: string | null;
  published: Date;
}

export interface ArchiveFilterCriteria {
  tags: string[];
  categories: string[];
  uncategorized: boolean;
}

export interface ArchiveYearGroup {
  year: number;
  posts: ArchivePostItem[];
}

/**
 * 从 URL 查询字符串解析归档筛选条件（支持 `?tag=`、`?category=` 与 `?uncategorized=true`）
 */
export function parseArchiveQuery(search: string): ArchiveFilterCriteria {
  const params = new URLSearchParams(search);
  const tags = params
    .getAll("tag")
    .map((item) => item.trim())
    .filter(Boolean);
  const categories = params
    .getAll("category")
    .map((item) => item.trim())
    .filter(Boolean);
  const uncategorizedParam = params.get("uncategorized");
  const uncategorized = uncategorizedParam !== null && uncategorizedParam !== "false" && uncategorizedParam !== "0";

  return { tags, categories, uncategorized };
}

/**
 * 判断单篇文章是否命中当前归档筛选条件
 */
export function matchesArchiveFilter(
  post: Pick<ArchivePostItem, "tags" | "category">,
  criteria: ArchiveFilterCriteria,
): boolean {
  if (criteria.tags.length > 0) {
    const hasMatchedTag = post.tags.some((tag) => criteria.tags.includes(tag));
    if (!hasMatchedTag) return false;
  }

  if (criteria.categories.length > 0) {
    if (!post.category || !criteria.categories.includes(post.category)) {
      return false;
    }
  }

  if (criteria.uncategorized && post.category && post.category.trim() !== "") {
    return false;
  }

  return true;
}

/**
 * 按筛选条件过滤文章列表并按年份倒序分组
 */
export function groupPostsByYear(posts: ArchivePostItem[], criteria?: ArchiveFilterCriteria): ArchiveYearGroup[] {
  const filtered = criteria ? posts.filter((post) => matchesArchiveFilter(post, criteria)) : posts;

  const map = new Map<number, ArchivePostItem[]>();
  for (const post of filtered) {
    const year = post.published.getFullYear();
    const bucket = map.get(year);
    if (bucket) {
      bucket.push(post);
    } else {
      map.set(year, [post]);
    }
  }

  return Array.from(map.entries())
    .toSorted((a, b) => b[0] - a[0])
    .map(([year, yearPosts]) => ({ year, posts: yearPosts }));
}
