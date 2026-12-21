import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

/**
 * Astro 7 Content Layer 集合定义
 *
 * Why: 采用 `glob()` Loader 对齐 Astro 7 Rust/Sätteri 编译管线以获得最优构建吞吐；
 * `glob()` 基于 github-slugger 规则稳定生成 `entry.id`（小写化、保留中文字符、空格转连字符），
 * 确保全站文章 URL 与线上 Twikoo 评论路径永久稳定一致。
 */
const posts = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    published: z.coerce.date(),
    updated: z.coerce.date().optional(),
    draft: z.boolean().optional().default(false),
    description: z.string().optional().default(""),
    image: z.string().optional().default(""),
    tags: z.array(z.string()).optional().default([]),
    category: z.string().optional().nullable().default(""),
    lang: z.string().optional().default(""),
  }),
});

const spec = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/spec" }),
  schema: z.object({}),
});

export const collections = {
  posts,
  spec,
};
