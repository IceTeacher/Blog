import {
  type ArchivePostItem,
  groupPostsByYear,
  matchesArchiveFilter,
  parseArchiveQuery,
} from "@utils/content/archive";
import { describe, expect, it } from "vitest";

const SAMPLE_POSTS: ArchivePostItem[] = [
  {
    slug: "post-2026",
    title: "2026 技术总结",
    tags: ["技术", "前端"],
    category: "代码人生",
    published: new Date(2026, 9, 29),
  },
  {
    slug: "post-2025-a",
    title: "海棠花开",
    tags: ["随笔"],
    category: "随笔",
    published: new Date(2025, 3, 11),
  },
  {
    slug: "post-2025-b",
    title: "未分类笔记",
    tags: ["折腾"],
    category: null,
    published: new Date(2025, 1, 2),
  },
];

describe("归档查询解析与年份分组纯函数", () => {
  it("应正确解析 tag、category 与 uncategorized 参数", () => {
    expect(parseArchiveQuery("?tag=%E6%8A%80%E6%9C%AF&category=%E4%BB%A3%E7%A0%81%E4%BA%BA%E7%94%9F")).toEqual({
      tags: ["技术"],
      categories: ["代码人生"],
      uncategorized: false,
    });
    expect(parseArchiveQuery("?uncategorized=true")).toEqual({
      tags: [],
      categories: [],
      uncategorized: true,
    });
  });

  it("应按年份倒序分组文章", () => {
    const groups = groupPostsByYear(SAMPLE_POSTS);
    expect(groups.map((g) => g.year)).toEqual([2026, 2025]);
    expect(groups[1]?.posts).toHaveLength(2);
  });

  it("应支持按标签、分类和未分类精准筛选", () => {
    const byTag = groupPostsByYear(SAMPLE_POSTS, parseArchiveQuery("?tag=随笔"));
    expect(byTag).toHaveLength(1);
    expect(byTag[0]?.posts.map((p) => p.slug)).toEqual(["post-2025-a"]);

    const byUncategorized = SAMPLE_POSTS.filter((p) =>
      matchesArchiveFilter(p, parseArchiveQuery("?uncategorized=true")),
    );
    expect(byUncategorized.map((p) => p.slug)).toEqual(["post-2025-b"]);
  });
});
