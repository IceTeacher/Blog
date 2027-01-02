import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { bannerConfig } from "../src/config/appearance/banner.ts";
import { publicImageFiles, poemRedirects } from "../src/plugins/astro/image-paths.ts";
import { init, parse } from "es-module-lexer";
import { REQUIRED_DIST_FILES } from "./edgeone.ts";

import { pagefindFiles } from "./pagefind-manifest.ts";
await init;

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
  for (const file of pagefindFiles(readFileSync(path.join(dist, "pagefind/pagefind-entry.json"), "utf8"))) {
    requireAsset(file.meta);
    requireAsset(file.wasm);
  }

  function checkStyles(css: string, file: string) {
    if (css.includes("/poem-card/")) throw new Error("诗词背景仍使用无指纹外链：" + file);
    if (css.includes("/fonts/ChenYuluoyan.woff2")) throw new Error("诗词 CSS 仍指向无指纹字体：" + file);
    for (const [, url] of css.matchAll(/url\(\s*["']?\/(_astro\/[^"'?#\s)]+)/g)) requireAsset(decodeURIComponent(url!));
  }

  for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
    if (file.startsWith("_astro" + path.sep) && file.endsWith(".js")) {
      // Rollup 的按需分块可能只在交互时请求，验证实际静态和动态导入，避开注释及字符串中的示例。
      const [imports] = parse(readFileSync(path.join(dist, file), "utf8"));
      for (const entry of imports) {
        if (!("specifier" in entry) || !entry.specifier) continue;
        const url = entry.specifier.split(/[?#]/, 1)[0]!;
        if (url.startsWith(".")) requireAsset(path.join(path.dirname(file), url));
        else if (url.startsWith("/_astro/")) requireAsset(url.slice(1));
      }
    } else if (file.endsWith(".css")) {
      checkStyles(readFileSync(path.join(dist, file), "utf8"), file);
    } else if (file.endsWith(".html")) {
      const html = readFileSync(path.join(dist, file), "utf8");
      for (const [, url] of html.matchAll(/\b(?:src|href)=["']\/(_astro\/[^"'?#\s]+)/g))
        requireAsset(decodeURIComponent(url!));
      // Astro 的多尺寸封面往往只有一个 src，其他视口及格式完全依赖候选列表。
      for (const [, candidates] of html.matchAll(/\b(?:image)?srcset=["']([^"']+)["']/gi)) {
        for (const [, url] of candidates!.matchAll(/(?:^|,)\s*\/(_astro\/[^,?#\s]+)/g)) {
          requireAsset(decodeURIComponent(url!));
        }
      }
      for (const [, css] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) checkStyles(css!, file);
    }
  }
}

/** 固定 URL 必须发布源图原始字节，首页分享元数据必须使用当前头图。 */
export function assertPublicImages(dist: string): void {
  for (const { source } of poemRedirects) {
    if (existsSync(path.join(dist, source))) throw new Error("部署目录残留旧图片：" + source);
  }
  for (const [pathname, file] of publicImageFiles) {
    const original = readFileSync(new URL("../src/assets/images/" + file, import.meta.url));
    const output = readFileSync(path.join(dist, pathname));
    if (!output.length || !original.equals(output)) throw new Error("公开图片与源图不一致：" + pathname);
  }
  const html = readFileSync(path.join(dist, "index.html"), "utf8");
  const canonical = html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1];
  if (!canonical) throw new Error("首页缺少 canonical 地址");
  const expected = new URL(bannerConfig.src, canonical).href;
  for (const name of ["og:image", "twitter:image"]) {
    const tag = html.match(new RegExp(`<meta\\b[^>]*(?:property|name)="${name}"[^>]*>`))?.[0];
    const url = tag?.match(/\bcontent="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&");
    if (url !== expected) throw new Error(`首页 ${name} 与头图配置不一致：${url}`);
  }
}
