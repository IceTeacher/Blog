import { ensureDefiniteImageStyle } from "@modules/markdown-nodes/media/render/sizing";
import { buildResponsiveImageAttrs, PROSE_IMAGE_SIZES, PROSE_IMAGE_WIDTHS } from "@utils/media/image-cdn";
import { getMediaDimensions, type MediaDimensions } from "@utils/media/dimensions";
import type { Element, Root } from "hast";
import { visit } from "unist-util-visit";

export type ImageDimensionLookup = (src: string) => MediaDimensions | undefined;

export interface RehypeImageOptimizeOptions {
  /** 可注入自定义尺寸查表器（便于单元测试与解耦） */
  lookup?: ImageDimensionLookup;
}

const RAW_IMG_TAG_RE = /<img\b([^>]*?)\s*(\/?)>/gi;
const ATTR_SRC_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const ATTR_SRCSET_RE = /\bsrcset\s*=/i;
const ATTR_LOADING_RE = /\bloading\s*=/i;
const ATTR_DECODING_RE = /\bdecoding\s*=/i;
const ATTR_IMG_STATE_RE = /\bdata-img-state\s*=/i;
const ATTR_FULL_WIDTH_RE = /\bdata-full-width\s*=/i;
const ATTR_FULL_HEIGHT_RE = /\bdata-full-height\s*=/i;
const ATTR_WIDTH_RE = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const ATTR_HEIGHT_RE = /\bheight\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const ATTR_STYLE_RE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

function hasAspectRatioInStyle(style: string): boolean {
  return /\baspect-ratio\s*:/i.test(style);
}

/**
 * 为原生 HTML 片段中的 `<img>` 标签无侵入补齐懒加载、异步解码与防 CLS 尺寸信息
 *
 * Why: Astro 的 Markdown 管线（`allowDangerousHtml: true`）会将文章中手写的 HTML `<img>`
 * 保留为 HAST `raw` 字符串节点而非 `element` 节点；单独处理 `raw` 节点可确保全部正文图片
 * （包括图文并排网格、带 `width="50%"` 的插图）均获得懒加载与防偏移保护。
 */
export function optimizeRawHtmlImages(html: string, lookup: ImageDimensionLookup = getMediaDimensions): string {
  return html.replace(RAW_IMG_TAG_RE, (fullMatch, rawAttrs: string, selfClose: string) => {
    let attrs = rawAttrs;
    const additions: string[] = [];

    if (!ATTR_LOADING_RE.test(attrs)) {
      additions.push('loading="lazy"');
    }
    if (!ATTR_DECODING_RE.test(attrs)) {
      additions.push('decoding="async"');
    }
    if (!ATTR_IMG_STATE_RE.test(attrs)) {
      additions.push('data-img-state="loading"');
    }

    const srcMatch = attrs.match(ATTR_SRC_RE);
    const src = srcMatch?.[1] ?? srcMatch?.[2] ?? "";
    const dims = src ? lookup(src) : undefined;

    if (src && !ATTR_SRCSET_RE.test(attrs)) {
      const responsive = buildResponsiveImageAttrs(src, {
        widths: PROSE_IMAGE_WIDTHS,
        sizes: PROSE_IMAGE_SIZES,
        naturalWidth: dims?.width,
      });
      if (responsive.fullSrc) {
        const quote = srcMatch?.[1] !== undefined ? '"' : "'";
        attrs = attrs.replace(ATTR_SRC_RE, `src=${quote}${responsive.src}${quote}`);
        if (responsive.srcset) additions.push(`srcset="${responsive.srcset}"`);
        if (responsive.sizes) additions.push(`sizes="${responsive.sizes}"`);
        additions.push(`data-full-src="${responsive.fullSrc}"`);
        if (dims) {
          if (!ATTR_FULL_WIDTH_RE.test(attrs)) additions.push(`data-full-width="${dims.width}"`);
          if (!ATTR_FULL_HEIGHT_RE.test(attrs)) additions.push(`data-full-height="${dims.height}"`);
        }
      }
    }

    if (dims || ATTR_STYLE_RE.test(attrs)) {
      const widthMatch = attrs.match(ATTR_WIDTH_RE);
      const heightMatch = attrs.match(ATTR_HEIGHT_RE);
      const widthVal = (widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3] ?? "").trim();
      const styleMatch = attrs.match(ATTR_STYLE_RE);
      const styleVal = styleMatch?.[1] ?? styleMatch?.[2] ?? "";

      const checked = ensureDefiniteImageStyle(styleVal, dims);
      if (checked.style !== styleVal && styleMatch) {
        const quote = styleMatch[1] !== undefined ? '"' : "'";
        attrs = attrs.replace(ATTR_STYLE_RE, `style=${quote}${checked.style}${quote}`);
      }

      if (dims && checked.shouldInjectHtmlDims) {
        if (!widthMatch && !heightMatch) {
          additions.push(`width="${dims.width}"`);
          additions.push(`height="${dims.height}"`);
        } else if (widthVal.endsWith("%") && !heightMatch && !hasAspectRatioInStyle(checked.style)) {
          // Why: 如 `width="50%"` 的并排插图不能覆写 width 属性，改为追加精确 `aspect-ratio`
          // 既保持原有百分比宽度排版，又在解码前锁定高度防止 CLS。
          const ratioDecl = `aspect-ratio: ${dims.width} / ${dims.height};`;
          if (styleMatch) {
            const quote = styleMatch[1] !== undefined ? '"' : "'";
            const trimmed = checked.style.trim();
            const sep = trimmed === "" || trimmed.endsWith(";") ? " " : "; ";
            attrs = attrs.replace(ATTR_STYLE_RE, `style=${quote}${trimmed}${sep}${ratioDecl}${quote}`);
          } else {
            additions.push(`style="${ratioDecl}"`);
          }
        }
      }
    }

    if (additions.length === 0 && attrs === rawAttrs) {
      return fullMatch;
    }

    const trimmedAttrs = attrs.trimEnd();
    const extra = additions.length > 0 ? ` ${additions.join(" ")}` : "";
    const closing = selfClose ? " />" : ">";
    return `<img${trimmedAttrs}${extra}${closing}`;
  });
}

interface RawHtmlNode {
  type: "raw";
  value: string;
}

function isRawHtmlNode(node: unknown): node is RawHtmlNode {
  return (
    typeof node === "object" &&
    node !== null &&
    (node as { type?: unknown }).type === "raw" &&
    typeof (node as { value?: unknown }).value === "string"
  );
}

/**
 * Rehype 正文图片优化插件：统一为 Markdown 与原生 HTML 正文图片注入
 * `loading="lazy"`、`decoding="async"` 以及构建期离线尺寸清单中的 `width`/`height`
 */
export function rehypeImageOptimize(options: RehypeImageOptimizeOptions = {}) {
  const lookup = options.lookup ?? getMediaDimensions;

  return (tree: Root) => {
    visit(tree, (node) => {
      if (node.type === "element" && node.tagName === "img") {
        const el = node as Element;
        const props = el.properties ?? {};
        el.properties = props;

        if (!props.loading) {
          props.loading = "lazy";
        }
        if (!props.decoding) {
          props.decoding = "async";
        }
        if (!props["data-img-state"] && !props.dataImgState) {
          props["data-img-state"] = "loading";
        }

        const src = typeof props.src === "string" ? props.src : "";
        const dims = src ? lookup(src) : undefined;
        const styleStr = typeof props.style === "string" ? props.style : "";

        if (src && !props.srcSet && !props.srcset) {
          const responsive = buildResponsiveImageAttrs(src, {
            widths: PROSE_IMAGE_WIDTHS,
            sizes: PROSE_IMAGE_SIZES,
            naturalWidth: dims?.width,
          });
          if (responsive.fullSrc) {
            props.src = responsive.src;
            if (responsive.srcset) props.srcset = responsive.srcset;
            if (responsive.sizes) props.sizes = responsive.sizes;
            props["data-full-src"] = responsive.fullSrc;
            if (dims) {
              props["data-full-width"] ??= dims.width;
              props["data-full-height"] ??= dims.height;
            }
          }
        }

        const checked = ensureDefiniteImageStyle(styleStr, dims);
        if (checked.style !== styleStr) {
          props.style = checked.style;
        }
        if (dims && checked.shouldInjectHtmlDims && !props.width && !props.height) {
          props.width = dims.width;
          props.height = dims.height;
        }
        return;
      }

      const candidate: unknown = node;
      if (isRawHtmlNode(candidate) && /<img\b/i.test(candidate.value)) {
        candidate.value = optimizeRawHtmlImages(candidate.value, lookup);
      }
    });
  };
}
