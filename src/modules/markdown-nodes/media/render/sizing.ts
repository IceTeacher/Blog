import type { MediaDimensions } from "@utils/media/dimensions";

export interface AspectRatioPair {
  readonly w: number;
  readonly h: number;
}

const RATIO_FRACTION_RE = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/;
const RATIO_DECIMAL_RE = /^(\d+(?:\.\d+)?)$/;
const CSS_LENGTH_RE = /^\d+(?:\.\d+)?(?:px|rem|em|vh|dvh|svh|lvh)$/i;

/**
 * 解析 `aspect-ratio` 字符串（支持 `"16/9"`、`"9 / 20"` 或正小数 `"1.777"`）
 */
export function parseAspectRatio(raw: string | undefined | null): AspectRatioPair | null {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.toLowerCase() === "natural" || trimmed.toLowerCase() === "auto") {
    return null;
  }

  const frac = trimmed.match(RATIO_FRACTION_RE);
  if (frac?.[1] && frac[2]) {
    const w = Number(frac[1]);
    const h = Number(frac[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { w, h };
    }
    return null;
  }

  const dec = trimmed.match(RATIO_DECIMAL_RE);
  if (dec?.[1]) {
    const w = Number(dec[1]);
    if (Number.isFinite(w) && w > 0) {
      return { w, h: 1 };
    }
  }
  return null;
}

/**
 * 格式化标准 CSS `aspect-ratio` 声明值
 */
export function formatRatioCss(ratio: AspectRatioPair): string {
  return `${ratio.w} / ${ratio.h}`;
}

/**
 * 校验安全的 CSS 长度值（如 `240px`、`32rem`、`520px`），拒绝样式注入
 */
export function sanitizeCssLength(raw: string | undefined | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !CSS_LENGTH_RE.test(trimmed)) return null;
  return trimmed;
}

/**
 * 基于目标高度（`height` 或 `max-height`）与宽高比，推导响应式确定宽度公式
 *
 * Why: 仅声明 `max-height: 520px; aspect-ratio: 9/20;` 而不声明确定宽/高轴时，
 * 按 CSS Box Sizing Level 4 规范，未解码 `<img>` 会塌陷为 `0px × 0px`，加载后骤然撑开造成整屏跳偏。
 * 使用 `min(calc(520px * 9 / 20), 100%)` 既在 `t=0` 精确锁定 `234×520`（零阴影拉宽、零 CLS），
 * 又能在窄屏容器宽度小于 `234px` 时自动等比收缩零横向溢出。
 */
export function computeResponsiveWidthForHeight(heightCss: string, ratio: AspectRatioPair): string {
  return `min(calc(${heightCss} * ${ratio.w} / ${ratio.h}), 100%)`;
}

/**
 * 从内联 `style` 字符串中精确读取指定 CSS 属性值（不误匹配 `max-width`/`max-height` 等前缀属性）
 */
export function extractStyleDecl(style: string, prop: string): string | null {
  const escaped = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|;)\\s*${escaped}\\s*:\\s*([^;]+)`, "i");
  const matched = style.match(re);
  return matched?.[1]?.trim() ?? null;
}

/**
 * 向内联 `style` 字符串安全追加一条 CSS 声明
 */
export function appendStyleDecl(style: string, decl: string): string {
  const trimmed = style.trim();
  if (!trimmed) return decl;
  return trimmed.endsWith(";") ? `${trimmed} ${decl}` : `${trimmed}; ${decl}`;
}

export interface DefiniteImageStyleResult {
  readonly style: string;
  readonly shouldInjectHtmlDims: boolean;
}

/**
 * 检查裸 HTML `<img>` 在存在 `aspect-ratio` 时是否缺少确定尺寸轴，并自动补齐防 0×0 塌陷兜底
 *
 * Why:
 * 1. 若已有确定 `width:`（非 `auto`）或确定 `height:`（非 `auto`），保持跳过 HTML `width`/`height`
 *    以避免破坏 `height: 430px; aspect-ratio: 734/1037` 类定高图；
 * 2. 若仅有 `max-height` + `aspect-ratio` 而无任何确定轴，自动补齐响应式确定宽度 `width: min(calc(...), 100%)`；
 * 3. 若仅有 `aspect-ratio` 而无任何宽/高/最大高度约束，则允许注入 HTML `width`/`height` 作为兜底固有尺寸。
 */
export function ensureDefiniteImageStyle(style: string, dims?: MediaDimensions): DefiniteImageStyleResult {
  const rawAspect = extractStyleDecl(style, "aspect-ratio");
  if (!rawAspect) {
    return { style, shouldInjectHtmlDims: true };
  }

  const widthDecl = extractStyleDecl(style, "width");
  const heightDecl = extractStyleDecl(style, "height");
  const hasDefiniteWidth = Boolean(widthDecl && widthDecl.toLowerCase() !== "auto");
  const hasDefiniteHeight = Boolean(heightDecl && heightDecl.toLowerCase() !== "auto");

  if (hasDefiniteWidth || hasDefiniteHeight) {
    return { style, shouldInjectHtmlDims: false };
  }

  const maxHeightDecl = sanitizeCssLength(extractStyleDecl(style, "max-height"));
  const ratio = parseAspectRatio(rawAspect) ?? (dims ? { w: dims.width, h: dims.height } : null);
  if (maxHeightDecl && ratio) {
    const responsiveWidth = computeResponsiveWidthForHeight(maxHeightDecl, ratio);
    return {
      style: appendStyleDecl(style, `width: ${responsiveWidth};`),
      shouldInjectHtmlDims: false,
    };
  }

  return { style, shouldInjectHtmlDims: true };
}
