/**
 * 外链媒体（图片 + 视频）原始尺寸同步脚本（构建期离线确定性防 CLS 数据源）
 *
 * Why: 博文封面、正文插图与演示视频包含大量外链资源，若在 `astro build` 期间直接发起远程探测会破坏
 * CI/离线环境构建确定性并拖慢构建。本脚本由开发者按需执行，利用 HTTP Range 仅读取少量文件头/尾字节，
 * 探测新增外链图片（栅格/SVG）与视频（MP4/WebM）的原始像素宽高，按字典序增量写入统一清单
 * `src/assets/media-dimensions.json`；构建期仅做纯内存 O(1) 查表。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

export interface MediaDimensions {
  width: number;
  height: number;
}

type MediaDimensionsMap = Record<string, MediaDimensions>;

const POSTS_DIR = path.resolve(process.cwd(), "src/content/posts");
const OUTPUT_FILE = path.resolve(process.cwd(), "src/assets/media-dimensions.json");
const REQUEST_TIMEOUT_MS = 15_000;
const CONCURRENCY = 6;
const VIDEO_EXT_RE = /\.(?:mp4|m4v|mov|webm)(?:$|[?#])/i;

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
 * 从 Markdown 源码中提取全部外链媒体 URL（封面、Markdown 图、原生 HTML <img>/<video>/<source> 与 ::video 指令）
 */
export function extractMediaUrls(markdown: string): string[] {
  const urls = new Set<string>();

  // 1. Frontmatter image 字段
  const fmMatch = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch?.[1]) {
    const imgLine = fmMatch[1].match(/^image:\s*["']?(https?:\/\/[^\s"']+)["']?/m);
    if (imgLine?.[1]) urls.add(imgLine[1].trim());
  }

  // 剥离围栏代码块，避免误扫示例代码中的占位 URL
  const withoutCode = markdown.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, "");

  // 2. Markdown 图片语法 ![alt](url "title")（兼容 alt 内嵌一层方括号如 ![b[l] + c](url)）
  for (const match of withoutCode.matchAll(
    /!\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*(https?:\/\/[^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g,
  )) {
    if (match[1]) urls.add(match[1].trim());
  }

  // 3. 原生 HTML <img> / <video> / <source> 的 src 与 poster（逐标签扫描，避免同一标签同时存在 src 与 poster 时漏提）
  for (const tagMatch of withoutCode.matchAll(/<(?:img|video|source)\b([^>]*)>/gi)) {
    const attrs = tagMatch[1] ?? "";
    for (const attrMatch of attrs.matchAll(/\b(?:src|poster)=["']\s*(https?:\/\/[^"']+?)\s*["']/gi)) {
      if (attrMatch[1]) urls.add(attrMatch[1].trim());
    }
  }

  // 4. `::video{...}` 指令中的 src 与 poster 属性
  for (const match of withoutCode.matchAll(/^::video\{([^}]*)\}/gm)) {
    const attrs = match[1] ?? "";
    for (const attrMatch of attrs.matchAll(/\b(?:src|poster)=["']\s*(https?:\/\/[^"']+?)\s*["']/gi)) {
      if (attrMatch[1]) urls.add(attrMatch[1].trim());
    }
  }

  return Array.from(urls);
}

/**
 * 解析 SVG 文本的固有宽高（优先 viewBox，其次 width/height 数值）
 */
export function parseSvgDimensions(svgText: string): MediaDimensions | null {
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

const MP4_CONTAINER_BOXES = new Set(["moov", "trak"]);

/**
 * 纯 Node 解析 ISO BMFF / MP4 缓冲区中的视频轨道显示尺寸（扫描 `moov -> trak -> tkhd`）
 *
 * Why: 避免强依赖宿主机 `ffprobe`，仅读取文件头部或尾部 ~128KB Range 字节即可确定性解析
 * 16.16 定点像素宽高，并结合 `tkhd` 旋转矩阵处理竖拍 90°/270° 视频的宽高对调。
 */
export function parseMp4Dimensions(buffer: Buffer): MediaDimensions | null {
  const scanRange = (start: number, end: number): MediaDimensions | null => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = buffer.readUInt32BE(offset);
      const type = buffer.toString("ascii", offset + 4, offset + 8);
      let headerSize = 8;

      if (size === 1) {
        if (offset + 16 > end) break;
        const bigSize = Number(buffer.readBigUInt64BE(offset + 8));
        if (!Number.isSafeInteger(bigSize) || bigSize < 16) break;
        size = bigSize;
        headerSize = 16;
      } else if (size === 0) {
        size = end - offset;
      }

      if (size < headerSize || offset + size > end) {
        // 片段可能位于 Range 边界，允许向内部探测 moov/trak
        if (!MP4_CONTAINER_BOXES.has(type)) break;
        size = end - offset;
      }

      const boxEnd = Math.min(offset + size, end);
      if (type === "tkhd") {
        const version = buffer.readUInt8(offset + headerSize);
        const matrixOffset = offset + headerSize + (version === 1 ? 52 : 40);
        const widthOffset = offset + headerSize + (version === 1 ? 88 : 76);
        const heightOffset = widthOffset + 4;
        if (heightOffset + 4 <= boxEnd) {
          const rawW = Math.round(buffer.readUInt32BE(widthOffset) / 65536);
          const rawH = Math.round(buffer.readUInt32BE(heightOffset) / 65536);
          if (rawW > 0 && rawH > 0) {
            const a = buffer.readInt32BE(matrixOffset);
            const b = buffer.readInt32BE(matrixOffset + 4);
            const rotated = a === 0 && b !== 0;
            return rotated ? { width: rawH, height: rawW } : { width: rawW, height: rawH };
          }
        }
      } else if (MP4_CONTAINER_BOXES.has(type)) {
        const found = scanRange(offset + headerSize, boxEnd);
        if (found) return found;
      }

      offset += size;
    }
    return null;
  };

  // 先做标准顶层 box 扫描；若缓冲区是从文件尾部截取（非 box 边界起始），则定位 `moov` 特征字再扫
  const direct = scanRange(0, buffer.length);
  if (direct) return direct;

  let idx = buffer.indexOf("moov", 4, "ascii");
  while (idx >= 4) {
    const found = scanRange(idx - 4, buffer.length);
    if (found) return found;
    idx = buffer.indexOf("moov", idx + 4, "ascii");
  }
  return null;
}

function readEbmlVint(buffer: Buffer, offset: number, keepMarker: boolean): { value: number; length: number } | null {
  if (offset >= buffer.length) return null;
  const first = buffer[offset]!;
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buffer.length) return null;
  let value = keepMarker ? first : first & ~mask;
  for (let i = 1; i < length; i++) {
    value = value * 256 + buffer[offset + i]!;
  }
  return { value, length };
}

/**
 * 纯 Node 解析 WebM/Matroska EBML 头部中的视频像素尺寸（`Video 0xE0 -> PixelWidth 0xB0 / PixelHeight 0xBA`）
 */
export function parseWebmDimensions(buffer: Buffer): MediaDimensions | null {
  let width = 0;
  let height = 0;

  // Matroska 容器 ID：Segment(0x18538067), Tracks(0x1654AE6B), TrackEntry(0xAE), Video(0xE0)
  const containers = new Set([0x18538067, 0x1654ae6b, 0xae, 0xe0]);

  const walk = (start: number, end: number): boolean => {
    let offset = start;
    while (offset < end) {
      const idToken = readEbmlVint(buffer, offset, true);
      if (!idToken) break;
      const sizeToken = readEbmlVint(buffer, offset + idToken.length, false);
      if (!sizeToken) break;

      const dataStart = offset + idToken.length + sizeToken.length;
      const dataEnd = Math.min(dataStart + sizeToken.value, end);

      if (idToken.value === 0xb0 && dataEnd - dataStart <= 4) {
        let v = 0;
        for (let i = dataStart; i < dataEnd; i++) v = v * 256 + buffer[i]!;
        if (v > 0) width = v;
      } else if (idToken.value === 0xba && dataEnd - dataStart <= 4) {
        let v = 0;
        for (let i = dataStart; i < dataEnd; i++) v = v * 256 + buffer[i]!;
        if (v > 0) height = v;
      } else if (containers.has(idToken.value)) {
        if (walk(dataStart, dataEnd)) return true;
      }

      if (width > 0 && height > 0) return true;
      if (dataEnd <= offset) break;
      offset = dataEnd;
    }
    return false;
  };

  walk(0, buffer.length);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * 获取外链图片或视频的原始像素宽高（优先 Range 仅读少量字节，必要时读尾部 moov 或全量回退）
 */
async function probeRemoteMedia(url: string): Promise<MediaDimensions | null> {
  const headers: Record<string, string> = {
    "User-Agent":
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    Referer: "https://www.rainafter.cn/",
  };

  const fetchBytes = async (
    range?: string,
  ): Promise<{ buffer: Buffer; contentType: string; totalSize?: number } | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: range ? { ...headers, Range: range } : headers,
        signal: controller.signal,
      });
      if (!res.ok && res.status !== 206) return null;
      const contentType = res.headers.get("content-type") || "";
      const contentRange = res.headers.get("content-range") || "";
      const totalMatch = contentRange.match(/\/(\d+)$/);
      const totalSize = totalMatch?.[1] ? Number(totalMatch[1]) : undefined;
      const buffer = Buffer.from(await res.arrayBuffer());
      return { buffer, contentType, totalSize };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  if (VIDEO_EXT_RE.test(url)) {
    const isWebm = /\.webm(?:$|[?#])/i.test(url);
    const head = await fetchBytes("bytes=0-131071");
    if (!head) return null;
    const fromHead = isWebm ? parseWebmDimensions(head.buffer) : parseMp4Dimensions(head.buffer);
    if (fromHead) return fromHead;

    // 非 faststart MP4 的 moov 位于文件末尾，仅拉取末尾 256KB 解析
    if (!isWebm && head.totalSize && head.totalSize > 131072) {
      const tailStart = Math.max(0, head.totalSize - 262144);
      const tail = await fetchBytes(`bytes=${tailStart}-${head.totalSize - 1}`);
      if (tail) {
        const fromTail = parseMp4Dimensions(tail.buffer);
        if (fromTail) return fromTail;
      }
    }
    return null;
  }

  const isSvg = /\.svg(?:$|[?#])/i.test(url);
  if (!isSvg) {
    const fast = await fetchBytes("bytes=0-65535");
    if (fast) {
      try {
        const meta = await sharp(fast.buffer).metadata();
        if (meta.width && meta.height) {
          const rotated = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
          return rotated ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
        }
      } catch {
        // 头部截断不足以解码元信息时回退全量下载
      }
    }
  }

  const full = await fetchBytes();
  if (!full) return null;
  if (full.contentType.includes("svg") || isSvg) {
    return parseSvgDimensions(full.buffer.toString("utf8"));
  }
  try {
    const meta = await sharp(full.buffer).metadata();
    if (meta.width && meta.height) {
      const rotated = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
      return rotated ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
    }
  } catch {
    return null;
  }
  return null;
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
  const forceRefresh = process.argv.includes("--force");
  let existing: MediaDimensionsMap = {};
  if (!forceRefresh) {
    try {
      existing = JSON.parse(await fs.readFile(OUTPUT_FILE, "utf8")) as MediaDimensionsMap;
    } catch {
      existing = {};
    }
  }

  const mdFiles = await collectMarkdownFiles(POSTS_DIR);
  const urlSet = new Set<string>();
  for (const file of mdFiles) {
    const content = await fs.readFile(file, "utf8");
    for (const u of extractMediaUrls(content)) {
      urlSet.add(u);
    }
  }

  const allUrls = Array.from(urlSet).toSorted();
  const pendingUrls = allUrls.filter((u) => !existing[u]);

  console.log(
    `[sync:media-dims] 扫描到 ${allUrls.length} 个去重外链媒体（图片/视频），已缓存 ${allUrls.length - pendingUrls.length} 个，待探测 ${pendingUrls.length} 个。`,
  );

  const failed: string[] = [];
  await mapWithConcurrency(pendingUrls, CONCURRENCY, async (url) => {
    const dims = await probeRemoteMedia(url);
    if (dims) {
      existing[url] = dims;
      console.log(`  ✓ ${dims.width}×${dims.height}  ${url}`);
    } else {
      failed.push(url);
      console.warn(`  ✗ 探测失败  ${url}`);
    }
  });

  // 按 URL 字典序稳定输出，避免无意义 Git diff
  const sorted: MediaDimensionsMap = {};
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
    `[sync:media-dims] 完成：已写入 ${Object.keys(sorted).length}/${allUrls.length} 条记录至 ${path.relative(process.cwd(), OUTPUT_FILE)}。`,
  );
  if (failed.length > 0) {
    console.warn(`[sync:media-dims] 仍有 ${failed.length} 个 URL 未探测成功（构建期将自动回退安全默认比例）。`);
  }
}

const isMain = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  await main();
}
