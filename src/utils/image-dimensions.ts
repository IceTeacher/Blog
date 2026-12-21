import imageDimensionsManifest from "@/assets/image-dimensions.json";

export interface ImageDimensions {
  width: number;
  height: number;
}

const dimensionsMap = imageDimensionsManifest as Record<string, ImageDimensions>;

/**
 * 从构建期离线尺寸清单中 O(1) 查询外链图片的原始像素宽高
 *
 * Why: 避免在 `astro build` / CI 构建阶段发起远程网络探测，保证构建 100% 确定性与离线可用；
 * 新增文章图片后通过 `pnpm run sync:image-dims` 增量更新清单即可。
 */
export function getImageDimensions(src: string | undefined | null): ImageDimensions | undefined {
  if (!src) return undefined;
  const trimmed = src.trim();
  const dims = dimensionsMap[trimmed];
  if (!dims || dims.width <= 0 || dims.height <= 0) return undefined;
  return dims;
}

/**
 * 将图片宽高转为标准 CSS `aspect-ratio` 值（如 `"4096 / 3072"`）
 */
export function formatAspectRatio(dims: ImageDimensions | undefined): string | undefined {
  if (!dims || dims.width <= 0 || dims.height <= 0) return undefined;
  return `${dims.width} / ${dims.height}`;
}
