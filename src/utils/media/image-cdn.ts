/**
 * 远程对象存储（腾讯云 COS + 数据万象 CI）响应式图片地址构建工具
 *
 * Why:
 * 1. 全站 87% 的文章封面与正文插图托管在 `resource.rainafter.cn`（腾讯云 COS），原图多为 3072×4096 级别（单张最高 4.36 MB）；
 * 2. 经实测 `resource.rainafter.cn` 已开启腾讯云数据万象基础图片处理（10 TB/月免费额度）且 EdgeOne 对含 query 的结果
 *    执行 `eo-cache-status: HIT` + `max-age=31536000` 边缘强缓存，一次处理全网复用；
 * 3. 本模块按展示场景生成免费基础处理 `imageMogr2/thumbnail/{w}x>/format/webp/quality/{q}/strip` 的 `srcset`/`sizes`，
 *    并在 `fullSrc` 中保留原图地址供 PhotoSwipe 灯箱放大查看。
 */

export const TENCENT_CI_HOSTS: ReadonlySet<string> = new Set(["resource.rainafter.cn"]);

const RASTER_EXT_RE = /\.(?:jpe?g|png|webp|bmp)$/i;

/** 首页/列表卡片封面响应式宽度梯度（桌面 252px / 移动 358px，2x 封顶 640w 兼顾清晰度与流量） */
export const CARD_COVER_WIDTHS = [320, 640] as const;
export const CARD_COVER_SIZES = "(max-width: 767px) calc(100vw - 2rem), 280px";

/** 文章详情页顶部封面响应式宽度梯度（1280px+ 桌面端实测封顶宽度 800px，1x 命中 800w、2x 命中 1280w） */
export const POST_COVER_WIDTHS = [480, 800, 1280] as const;
export const POST_COVER_SIZES = "(max-width: 767px) calc(100vw - 3rem), 800px";

/** Markdown 正文插图响应式宽度梯度（与文章封面同处 `#post-container`，桌面端封顶宽度 800px） */
export const PROSE_IMAGE_WIDTHS = [480, 800, 1280] as const;
export const PROSE_IMAGE_SIZES = "(max-width: 767px) calc(100vw - 3rem), 800px";

export interface ResponsiveImageOptions {
  widths: readonly number[];
  sizes: string;
  naturalWidth?: number | undefined;
  quality?: number | undefined;
}

export interface ResponsiveImageAttrs {
  src: string;
  srcset?: string;
  sizes?: string;
  fullSrc?: string;
}

/**
 * 判断外链图片是否支持腾讯云数据万象基础缩放处理（仅处理已知 COS 域名下未带查询串的栅格图）
 */
export function supportsTencentCiResize(src: string): boolean {
  if (!src || !/^https?:\/\//i.test(src)) return false;
  try {
    const parsed = new URL(src);
    if (!TENCENT_CI_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    if (parsed.search.length > 0) return false;
    return RASTER_EXT_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * 拼装腾讯云数据万象免费基础图片处理参数 URL（`>` 仅缩小不放大，去 EXIF，输出 WebP）
 */
export function buildTencentCiUrl(src: string, width: number, quality = 78): string {
  const safeWidth = Math.max(64, Math.round(width));
  const safeQuality = Math.min(95, Math.max(50, Math.round(quality)));
  return `${src}?imageMogr2/thumbnail/${safeWidth}x>/format/webp/quality/${safeQuality}/strip`;
}

/**
 * 为外链图片生成响应式 `src` / `srcset` / `sizes` 与灯箱原图 `fullSrc`；
 * 非支持域名或 SVG/GIF 动图原样透传，不做任何修改。
 */
export function buildResponsiveImageAttrs(src: string, options: ResponsiveImageOptions): ResponsiveImageAttrs {
  if (!supportsTencentCiResize(src)) {
    return { src };
  }

  const quality = options.quality ?? 78;
  const maxWidth =
    typeof options.naturalWidth === "number" && options.naturalWidth > 0 ? options.naturalWidth : undefined;

  const uniqueWidths = Array.from(new Set(options.widths))
    .filter((w) => w > 0)
    .toSorted((a, b) => a - b);

  // 若已知原图宽度，剔除大于原图宽度的多余档位，并保留一档 <= 原图宽度的上限避免浪费
  const effectiveWidths =
    maxWidth !== undefined
      ? uniqueWidths.filter((w) => w < maxWidth).concat(maxWidth <= (uniqueWidths.at(-1) ?? maxWidth) ? [maxWidth] : [])
      : uniqueWidths;

  const dedupedWidths = Array.from(new Set(effectiveWidths)).toSorted((a, b) => a - b);
  if (dedupedWidths.length === 0) {
    return { src };
  }

  // 若原图本身已小于等于最小档位，仅输出单档轻压缩 WebP，无需多余 srcset
  if (dedupedWidths.length === 1) {
    const onlyWidth = dedupedWidths[0]!;
    return {
      src: buildTencentCiUrl(src, onlyWidth, quality),
      fullSrc: src,
    };
  }

  const srcset = dedupedWidths.map((w) => `${buildTencentCiUrl(src, w, quality)} ${w}w`).join(", ");
  // 默认回退 src 取最大档位（桌面端主命中或不支持 srcset 的旧端）
  const fallbackWidth = dedupedWidths.at(-1)!;

  return {
    src: buildTencentCiUrl(src, fallbackWidth, quality),
    srcset,
    sizes: options.sizes,
    fullSrc: src,
  };
}
