import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { REQUIRED_DIST_FILES } from "./edgeone.ts";

/** 逐项校验部署入口及实际引用，防止静态托管以 HTML 回退页掩盖缺失的二进制或脚本。 */
export function assertDistAssets(dist: string): void {
  const verified = new Set<string>();
  function requireAsset(relative: string) {
    if (verified.has(relative)) return;
    const file = path.join(dist, relative);
    const info = statSync(file, { throwIfNoEntry: false });
    if (!info?.isFile() || !info.size) throw new Error("构建产物缺失或为空：" + relative);
    verified.add(relative);
  }

  for (const file of REQUIRED_DIST_FILES) requireAsset(file);
  // 元数据文件名由索引内容决定，按清单逐个校验，避免拿到上一版残留的分片。
  const { languages } = JSON.parse(readFileSync(path.join(dist, "pagefind/pagefind-entry.json"), "utf8")) as {
    languages?: Record<string, { hash: string; page_count: number; wasm: string | null }>;
  };
  if (!languages || !Object.keys(languages).length) throw new Error("Pagefind 缺少语言索引");
  for (const entry of Object.values(languages)) {
    if (typeof entry?.hash !== "string" || !/^[\w-]+$/.test(entry.hash) || !(entry.page_count > 0))
      throw new Error("Pagefind 索引无效");
    requireAsset(`pagefind/pagefind.${entry.hash}.pf_meta`);
    const wasm = entry.wasm || "unknown";
    if (!/^[\w-]+$/.test(wasm)) throw new Error("Pagefind WASM 名称无效");
    requireAsset(`pagefind/wasm.${wasm}.pagefind`);
  }

  for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".html") && !file.endsWith(".css")) continue;
    const content = readFileSync(path.join(dist, file), "utf8");
    const references = file.endsWith(".html")
      ? /\b(?:src|href)=["']\/(_astro\/[^"'?#\s]+\.(?:js|css|woff2))(?=["'?#])/g
      : /url\(\s*["']?\/(_astro\/[^"'?#\s)]+\.woff2)(?=["'?#)])/g;
    for (const match of content.matchAll(references)) requireAsset(decodeURIComponent(match[1]!));
    if (file.endsWith(".css") && content.includes("/fonts/ChenYuluoyan.woff2")) {
      throw new Error("诗词 CSS 仍指向无指纹字体：" + file);
    }
  }
}
