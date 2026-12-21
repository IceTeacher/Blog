import fs from "node:fs/promises";
import path from "node:path";

/** 基础中文与诗词标点集合，始终保留在子集字体中 */
export const BASE_POEM_PUNCTUATION = "，。！？；：\"\"''（）【】《》、…—/ ";

const POEM_BLOCK_REGEX = /:::poem(?:\{([^}]*)\})?\r?\n([\s\S]*?)\r?\n:::/g;
const ATTR_VALUE_REGEX = /(?:title|author)\s*=\s*["']([^"']*)["']/g;

/**
 * 从单篇 Markdown 源码中提取所有 `:::poem` 指令使用到的字符（含标题、作者与诗句）
 *
 * Why: 若依赖 Rehype 渲染期的内存副作用收集字符，在 Vite `buildStart` 钩子执行时
 * Markdown 可能尚未编译完毕，容易在干净 CI 构建中漏字。
 * 直接确定性扫描源码目录可保证任何构建顺序下子集字符都 100% 完整且可单元测试。
 */
export function extractPoemCharsFromMarkdown(markdown: string): Set<string> {
  const chars = new Set<string>();
  const matches = markdown.matchAll(POEM_BLOCK_REGEX);

  for (const match of matches) {
    const rawAttrs = match[1] ?? "";
    const body = match[2] ?? "";

    for (const attrMatch of rawAttrs.matchAll(ATTR_VALUE_REGEX)) {
      for (const ch of attrMatch[1] ?? "") {
        if (ch.trim()) chars.add(ch);
      }
    }

    for (const ch of body) {
      if (ch !== "\r" && ch !== "\n") {
        chars.add(ch);
      }
    }
  }

  return chars;
}

/**
 * 扫描指定内容目录下所有 Markdown 文件，返回去重且排序后的诗词字符字符串
 */
export async function collectPoemCharsFromDir(contentDir: string): Promise<string> {
  const chars = new Set<string>(BASE_POEM_PUNCTUATION);

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (/\.mdx?$/i.test(entry.name)) {
        const raw = await fs.readFile(fullPath, "utf8");
        for (const ch of extractPoemCharsFromMarkdown(raw)) {
          chars.add(ch);
        }
      }
    }
  }

  await walk(contentDir);
  return Array.from(chars).toSorted().join("");
}
