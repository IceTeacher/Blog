import mediaDimensionsManifest from "@/assets/media-dimensions.json";

export interface MediaDimensions {
  width: number;
  height: number;
}

const dimensionsMap = mediaDimensionsManifest as Record<string, MediaDimensions>;

/**
 * 从构建期离线尺寸清单中 O(1) 查询外链图片与视频的原始像素宽高
 *
 * Why: 避免在 `astro build` / CI 构建阶段发起远程网络探测，保证构建 100% 确定性与离线可用；
 * 新增文章图片或视频后通过 `pnpm run sync:media-dims` 增量更新清单即可。
 */
export function getMediaDimensions(src: string | undefined | null): MediaDimensions | undefined {
  if (!src) return undefined;
  const trimmed = src.trim();
  const dims = dimensionsMap[trimmed];
  if (!dims || dims.width <= 0 || dims.height <= 0) return undefined;
  return dims;
}

/**
 * 将媒体宽高转为标准 CSS `aspect-ratio` 值（如 `"4096 / 3072"` 或 `"1920 / 1080"`）
 */
export function formatAspectRatio(dims: MediaDimensions | undefined): string | undefined {
  if (!dims || dims.width <= 0 || dims.height <= 0) return undefined;
  return `${dims.width} / ${dims.height}`;
}
