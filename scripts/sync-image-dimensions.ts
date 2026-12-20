/**
 * 外链图片原始尺寸同步脚本（构建期离线确定性防 CLS 数据源）
 *
 * Why: 博文封面与正文包含大量外链图床图片，若在 `astro build` 期间直接请求远程图片会破坏
 * CI/离线环境构建确定性并拖慢构建。本脚本由开发者按需执行，探测新增外链图的原始像素宽高，
 * 按字典序增量写入图片尺寸清单纳入版本控制；构建期仅做纯内存 O(1) 查表。
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

interface ImageDimensions {
  width: number;
  height: number;
}

type ImageDimensionsMap = Record<string, ImageDimensions>;

const POSTS_DIR = path.resolve(process.cwd(), "src/content/posts");
const OUTPUT_FILE = path.resolve(process.cwd(), "src/assets/image-dimensions.json");
const REQUEST_TIMEOUT_MS = 15_000;
const CONCURRENCY = 6;
const FORCE_REFRESH = process.argv.includes("--force");

/**
 * 递归收集目录下全部 Markdown 文件
 */
async function collectMarkdownFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(fullPath)));
    } else if (entry.name.endsWith(".md") || entry.name.endsWith(".mdx")) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * 从 Markdown 源码中提取全部外链图片 URL（封面 + Markdown 语法 + 原生 HTML <img>）
 */
function extractImageUrls(markdown: string): string[] {
  const urls = new Set<string>();

  // 1. Frontmatter image 字段
  const fmMatch = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch?.[1]) {
    const imgLine = fmMatch[1].match(/^image:\s*["']?(https?:\/\/[^\s"']+)["']?/m);
    if (imgLine?.[1]) urls.add(imgLine[1].trim());
  }

  // 2. Markdown 图片语法 ![alt](url "title")（兼容 alt 内嵌一层方括号如 ![b[l] + c](url)）
  for (const match of markdown.matchAll(
    /!\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(https?:\/\/[^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g,
  )) {
    if (match[1]) urls.add(match[1].trim());
  }

  // 3. 原生 HTML <img ... src="https://...">
  for (const match of markdown.matchAll(/<img\b[^>]*\bsrc=["'](https?:\/\/[^"']+)["']/gi)) {
    if (match[1]) urls.add(match[1].trim());
  }

  return Array.from(urls);
}

/**
 * 解析 SVG 文本的固有宽高（优先 viewBox，其次 width/height 数值）
 */
function parseSvgDimensions(svgText: string): ImageDimensions | null {
  const svgTag = svgText.match(/<svg\b[^>]*>/i)?.[0];
  if (!svgTag) return null;

  const viewBoxMatch = svgTag.match(/\bviewBox=["']([^"']+)["']/i);
  if (viewBoxMatch?.[1]) {
    const parts = viewBoxMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [, , rawW, rawH] = parts;
    if (parts.length === 4 && rawW !== undefined && rawH !== undefined && rawW > 0 && rawH > 0) {
      return { width: Math.round(rawW), height: Math.round(rawH) };
    }
  }

  const wMatch = svgTag.match(/\bwidth=["']([\d.]+)(?:px)?["']/i);
  const hMatch = svgTag.match(/\bheight=["']([\d.]+)(?:px)?["']/i);
  if (wMatch?.[1] && hMatch?.[1]) {
    const width = Math.round(Number(wMatch[1]));
    const height = Math.round(Number(hMatch[1]));
    if (width > 0 && height > 0) return { width, height };
  }

  return null;
}

/**
 * 获取图片原始像素宽高（优先 Range 仅读取前 64KB 头部字节，失败时回退全量下载）
 */
async function probeRemoteImage(url: string): Promise<ImageDimensions | null> {
  const headers: Record<string, string> = {
    "User-Agent": "rainafter-blog-dim-sync/1.0",
    Referer: "https://www.rainafter.cn/",
  };

  const tryFetch = async (useRange: boolean): Promise<ImageDimensions | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: useRange ? { ...headers, Range: "bytes=0-65535" } : headers,
        signal: controller.signal,
      });
      if (!res.ok && res.status !== 206) return null;
      const contentType = res.headers.get("content-type") || "";
      const buffer = Buffer.from(await res.arrayBuffer());

      if (contentType.includes("svg") || url.toLowerCase().endsWith(".svg")) {
        return parseSvgDimensions(buffer.toString("utf8"));
      }

      const meta = await sharp(buffer).metadata();
      if (meta.width && meta.height) {
        // EXIF 方向为 5~8（旋转 90°/270°）时，浏览器渲染后的显示宽高会对调
        const rotated = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
        return rotated ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const isSvg = url.toLowerCase().endsWith(".svg");
  if (!isSvg) {
    const fast = await tryFetch(true);
    if (fast) return fast;
  }
  return tryFetch(false);
}

/**
 * 带并发上限的异步任务执行器
 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = Array.from({ length: items.length }) as R[];
  let cursor = 0;

  async function run(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx] as T);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function main(): Promise<void> {
  let existing: ImageDimensionsMap = {};
  if (!FORCE_REFRESH) {
    try {
      existing = JSON.parse(await fs.readFile(OUTPUT_FILE, "utf8")) as ImageDimensionsMap;
    } catch {
      existing = {};
    }
  }

  const mdFiles = await collectMarkdownFiles(POSTS_DIR);
  const urlSet = new Set<string>();
  for (const file of mdFiles) {
    const content = await fs.readFile(file, "utf8");
    for (const u of extractImageUrls(content)) {
      urlSet.add(u);
    }
  }

  const allUrls = Array.from(urlSet).toSorted();
  const pendingUrls = allUrls.filter((u) => !existing[u]);

  console.log(
    `[sync:image-dims] 扫描到 ${allUrls.length} 个去重外链图，已缓存 ${allUrls.length - pendingUrls.length} 个，待探测 ${pendingUrls.length} 个。`,
  );

  const failed: string[] = [];
  await mapWithConcurrency(pendingUrls, CONCURRENCY, async (url) => {
    const dims = await probeRemoteImage(url);
    if (dims) {
      existing[url] = dims;
      console.log(`  ✓ ${dims.width}×${dims.height}  ${url}`);
    } else {
      failed.push(url);
      console.warn(`  ✗ 探测失败  ${url}`);
    }
  });

  // 按 URL 字典序稳定输出，避免无意义 Git diff
  const sorted: ImageDimensionsMap = {};
  for (const key of Object.keys(existing).toSorted()) {
    const dims = existing[key];
    if (urlSet.has(key) && dims) {
      sorted[key] = dims;
    }
  }

  await fs.mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  await fs.writeFile(OUTPUT_FILE, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");

  // Why: Astro Content Layer 仅在 md 文件或 astro.config.ts 变动时重建渲染缓存；
  // 尺寸清单更新后顺手清理 data-store.json，确保下一次 build/dev 立即把新增宽高注入正文 HTML。
  if (pendingUrls.length > 0) {
    await Promise.all([
      fs.rm(path.resolve(process.cwd(), "node_modules/.astro/data-store.json"), { force: true }),
      fs.rm(path.resolve(process.cwd(), ".astro/data-store.json"), { force: true }),
    ]);
  }

  console.log(
    `[sync:image-dims] 完成：已写入 ${Object.keys(sorted).length}/${allUrls.length} 条记录至 ${path.relative(process.cwd(), OUTPUT_FILE)}。`,
  );
  if (failed.length > 0) {
    console.warn(`[sync:image-dims] 仍有 ${failed.length} 个 URL 未探测成功（构建期将自动回退 CSS 兜底占位）。`);
  }
}

await main();
