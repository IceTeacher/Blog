import { getMediaDimensions, type MediaDimensions } from "@utils/media-dimensions";
import type { Element, ElementContent } from "hast";
import { h } from "hastscript";
import {
  type AspectRatioPair,
  appendStyleDecl,
  computeResponsiveWidthForHeight,
  formatRatioCss,
  parseAspectRatio,
  sanitizeCssLength,
} from "./sizing";
import { type MediaDimensionLookup, VideoComponent } from "./video";

const VALID_COLS = new Set(["1", "2", "3", "4", "auto"]);
const VALID_FIT = new Set(["cover", "contain"]);

function hasClass(el: Element, className: string): boolean {
  const cls: unknown = el.properties?.className;
  if (Array.isArray(cls)) return cls.includes(className);
  if (typeof cls === "string") return cls.split(/\s+/).includes(className);
  return false;
}

function addClass(el: Element, className: string): void {
  const props = (el.properties ??= {});
  const cls: unknown = props.className;
  if (Array.isArray(cls)) {
    if (!cls.includes(className)) cls.push(className);
  } else if (typeof cls === "string") {
    const tokens = cls.split(/\s+/).filter(Boolean);
    if (!tokens.includes(className)) tokens.push(className);
    props.className = tokens;
  } else {
    props.className = [className];
  }
}

function parsePositiveInt(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return Math.round(val);
  if (typeof val === "string") {
    const parsed = Number.parseInt(val, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function resolveImgDims(img: Element, lookup: MediaDimensionLookup): MediaDimensions | undefined {
  const props = img.properties ?? {};
  const fullW = parsePositiveInt(props["data-full-width"] ?? props.dataFullWidth);
  const fullH = parsePositiveInt(props["data-full-height"] ?? props.dataFullHeight);
  if (fullW && fullH) return { width: fullW, height: fullH };

  const attrW = parsePositiveInt(props.width);
  const attrH = parsePositiveInt(props.height);
  if (attrW && attrH) return { width: attrW, height: attrH };

  const fullSrc = typeof props["data-full-src"] === "string" ? props["data-full-src"] : undefined;
  const src = typeof props.src === "string" ? props.src : undefined;
  return lookup(fullSrc ?? src ?? "");
}

interface GallerySizingOptions {
  readonly ratio: AspectRatioPair | null;
  readonly height: string | null;
  readonly maxHeight: string | null;
  readonly fit: string | null;
  readonly lookup: MediaDimensionLookup;
}

function buildImageGalleryItem(img: Element, opts: GallerySizingOptions): Element {
  const props = (img.properties ??= {});
  const caption = typeof props.title === "string" ? props.title.trim() : "";
  if ("title" in props) {
    delete props.title;
  }

  addClass(img, "md-gallery-img");
  const dims = resolveImgDims(img, opts.lookup);
  const effectiveRatio = opts.ratio ?? (dims ? { w: dims.width, h: dims.height } : null);
  const targetHeight = opts.height ?? opts.maxHeight;

  let style = typeof props.style === "string" ? props.style : "";

  if (targetHeight && effectiveRatio) {
    // Why: 无论是定高对比图还是限高竖屏截图，均统一使用响应式确定宽度 + aspect-ratio，
    // 保证首帧 t=0 即锁定精确像素盒（0 CLS），且在窄屏下等比缩小不溢流、不变形。
    const responsiveWidth = computeResponsiveWidthForHeight(targetHeight, effectiveRatio);
    style = appendStyleDecl(style, `width: ${responsiveWidth};`);
    if (opts.maxHeight) {
      style = appendStyleDecl(style, `max-height: ${opts.maxHeight};`);
    }
    style = appendStyleDecl(style, `aspect-ratio: ${formatRatioCss(effectiveRatio)};`);
    if (opts.fit) {
      style = appendStyleDecl(style, `object-fit: ${opts.fit};`);
    }
    // 移除 HTML presentational width/height 避免覆盖 CSS width/aspect-ratio（保留 data-full-* 供灯箱读取）
    delete props.width;
    delete props.height;
  } else if (opts.ratio) {
    style = appendStyleDecl(style, "width: 100%;");
    style = appendStyleDecl(style, `aspect-ratio: ${formatRatioCss(opts.ratio)};`);
    style = appendStyleDecl(style, `object-fit: ${opts.fit ?? "cover"};`);
    delete props.width;
    delete props.height;
  } else {
    style = appendStyleDecl(style, "width: 100%;");
    if (effectiveRatio) {
      style = appendStyleDecl(style, `aspect-ratio: ${formatRatioCss(effectiveRatio)};`);
    }
    if (opts.fit) {
      style = appendStyleDecl(style, `object-fit: ${opts.fit};`);
    }
  }

  props.style = style;

  const itemChildren: ElementContent[] = [img];
  if (caption) {
    itemChildren.push(h("figcaption", { class: "md-media-caption" }, caption));
  }
  return h("figure", { class: "md-media-figure md-gallery-item" }, itemChildren);
}

function applyVideoGalleryRatio(figureEl: Element, opts: GallerySizingOptions): Element {
  addClass(figureEl, "md-gallery-item");
  const hasExplicitRatio = Boolean(
    figureEl.properties?.["data-explicit-ratio"] || figureEl.properties?.dataExplicitRatio,
  );
  if (opts.ratio && !hasExplicitRatio) {
    const visitEl = (node: ElementContent): void => {
      if (node.type !== "element") return;
      if (node.tagName === "video") {
        const props = (node.properties ??= {});
        let style = `aspect-ratio: ${formatRatioCss(opts.ratio!)};`;
        style = appendStyleDecl(style, `object-fit: ${opts.fit ?? "cover"};`);
        props.style = style;
        return;
      }
      for (const child of node.children ?? []) {
        visitEl(child);
      }
    };
    visitEl(figureEl);
  }
  return figureEl;
}

function collectGalleryItems(nodes: ElementContent[], opts: GallerySizingOptions): Element[] {
  const items: Element[] = [];

  for (const node of nodes) {
    if (node.type !== "element") continue;

    if (node.tagName === "img") {
      items.push(buildImageGalleryItem(node, opts));
      continue;
    }

    // 兼容 rehype-components 先于或晚于子 `::video`（md-video）节点执行的两种遍历顺序
    if (node.tagName === "md-video") {
      const renderedVideo = VideoComponent(
        (node.properties ?? {}) as Record<string, string | boolean | undefined>,
        [],
        opts.lookup,
      );
      items.push(applyVideoGalleryRatio(renderedVideo, opts));
      continue;
    }

    if (node.tagName === "figure" && hasClass(node, "md-video-figure")) {
      items.push(applyVideoGalleryRatio(node, opts));
      continue;
    }

    if (node.tagName === "p" || node.tagName === "div") {
      items.push(...collectGalleryItems(node.children ?? [], opts));
    }
  }

  return items;
}

/**
 * 渲染统一图集与媒体网格指令 `:::gallery{cols="auto|1|2|3|4" min="300px" ratio="..." height="..." maxHeight="..." fit="..." caption="..."}`
 *
 * Why:
 * 1. 取代各博文内散落的手写 HTML `<div>` 网格与 `color: gray` 图注，全站统一圆角、间距、零边框与暗色模式可读性；
 * 2. 内部直接书写标准 Markdown 图片（`![alt](url "单图说明")`）或 `::video{...}`，天然复用 `rehype-image-optimize`
 *    的腾讯云 COS 响应式 `srcset`、离线尺寸清单查表与 PhotoSwipe 单图原图灯箱；
 * 3. 构建期强制为每项输出确定几何尺寸，从源头杜绝冷启动目录跳转跳偏与 CLS。
 */
function readPropText(properties: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = properties[key];
    if (typeof val === "string") return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return undefined;
}

export function GalleryComponent(
  properties: Record<string, unknown>,
  children: ElementContent[],
  lookup?: MediaDimensionLookup,
): Element {
  const resolveDims: MediaDimensionLookup = typeof lookup === "function" ? lookup : getMediaDimensions;
  const rawCols = readPropText(properties, "cols")?.toLowerCase() ?? "auto";
  const cols = VALID_COLS.has(rawCols) ? rawCols : "auto";
  const minWidth = sanitizeCssLength(readPropText(properties, "min")) ?? "300px";
  const ratio = parseAspectRatio(readPropText(properties, "ratio"));
  const height = sanitizeCssLength(readPropText(properties, "height"));
  const maxHeight = sanitizeCssLength(readPropText(properties, "maxHeight", "maxheight", "max-height"));
  const rawFit = readPropText(properties, "fit")?.toLowerCase() ?? "";
  const fit = VALID_FIT.has(rawFit) ? rawFit : null;
  const caption = readPropText(properties, "caption") ?? "";

  const items = collectGalleryItems(children ?? [], { ratio, height, maxHeight, fit, lookup: resolveDims });
  if (items.length === 0) {
    return h("div", { class: "hidden" }, "无效的媒体网格指令。（请至少包含一张 Markdown 图片或 `::video` 指令）");
  }

  const gridStyle = cols === "auto" ? `--md-gallery-min: ${minWidth};` : `--md-gallery-cols: ${cols};`;
  const gridProps: Record<string, string> = {
    class: cols === "1" ? "md-gallery-grid md-gallery-single" : "md-gallery-grid",
    "data-cols": cols,
    style: gridStyle,
  };

  const galleryChildren: ElementContent[] = [h("div", gridProps, items)];
  if (caption) {
    galleryChildren.push(h("figcaption", { class: "md-media-caption md-gallery-caption" }, caption));
  }

  return h("figure", { class: "md-gallery", "data-media-node": "gallery" }, galleryChildren);
}
