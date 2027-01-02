import { getMediaDimensions, type MediaDimensions } from "@utils/media/dimensions";
import type { Element, ElementContent } from "hast";
import { h } from "hastscript";
import { formatRatioCss, parseAspectRatio } from "./sizing";

export type MediaDimensionLookup = (src: string) => MediaDimensions | undefined;

const VALID_PRELOAD = new Set(["none", "metadata", "auto"]);
const VALID_FIT = new Set(["cover", "contain"]);

function parseBooleanAttr(raw: string | boolean | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) return defaultValue;
  if (typeof raw === "boolean") return raw;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "" || normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return defaultValue;
}

/**
 * 渲染统一视频指令 `::video{src="..." preset="player|showcase" caption="..." ...}`
 *
 * Why:
 * 1. 构建期通过 `media-dimensions.json`（或显式 `ratio`）注入 `width`/`height` 与 `aspect-ratio`，
 *    彻底杜绝视频元数据到达前按 HTML 默认 `150px` 渲染、就绪后跃迁至 `450px` 引起的整屏跳偏；
 * 2. `preset="showcase"`（演示循环模式）不输出会迫使浏览器忽略 `preload` 的原生 `autoplay` 属性，
 *    改为由 `<media-video>` 群岛在进入视口时按需播放、离屏自动暂停，避免首屏并发拖取数十 MB 视频流；
 * 3. `preset="player"`（默认播放模式）直接输出带 `controls` 的静态 `<video>`，客户端 0 B 运行时 JS。
 */
export function VideoComponent(
  properties: Record<string, unknown>,
  children: ElementContent[] = [],
  lookup?: MediaDimensionLookup,
): Element {
  const resolveDims: MediaDimensionLookup = typeof lookup === "function" ? lookup : getMediaDimensions;
  if (Array.isArray(children) && children.length > 0) {
    return h("div", { class: "hidden" }, '无效的视频指令。（请使用叶指令 `::video{src="..."}`）');
  }

  const src = typeof properties.src === "string" ? properties.src.trim() : "";
  if (!src) {
    return h("div", { class: "hidden" }, "无效的视频指令。（缺少必填属性 `src`）");
  }

  const presetRaw = typeof properties.preset === "string" ? properties.preset.trim().toLowerCase() : "";
  const explicitAutoplay =
    properties.autoplay !== undefined
      ? parseBooleanAttr(properties.autoplay as string | boolean | undefined, false)
      : undefined;
  const isShowcase = presetRaw === "showcase" || (presetRaw === "" && explicitAutoplay === true);

  const controls = parseBooleanAttr(properties.controls as string | boolean | undefined, !isShowcase);
  const loop = parseBooleanAttr(properties.loop as string | boolean | undefined, isShowcase);
  const muted = parseBooleanAttr(properties.muted as string | boolean | undefined, isShowcase);
  const playsinline = parseBooleanAttr(properties.playsinline as string | boolean | undefined, true);

  const poster = typeof properties.poster === "string" ? properties.poster.trim() : "";
  const rawPreload = typeof properties.preload === "string" ? properties.preload.trim().toLowerCase() : "";
  // Why: 展示型视频已在静态 HTML 锁定 aspect-ratio，默认 preload="none" 可避免首屏或深层锚点跳转时
  // 并发拉取全部离屏 MP4 Range 分片阻塞 window.load 与挤占带宽，待进入视口再由 <media-video> 按需激活。
  const preload = VALID_PRELOAD.has(rawPreload) ? rawPreload : isShowcase || poster ? "none" : "metadata";

  const dims = resolveDims(src);
  const explicitRatio = typeof properties.ratio === "string" ? parseAspectRatio(properties.ratio) : null;
  const ratio = explicitRatio ?? (dims ? { w: dims.width, h: dims.height } : { w: 16, h: 9 });

  const rawFit = typeof properties.fit === "string" ? properties.fit.trim().toLowerCase() : "";
  const fit = VALID_FIT.has(rawFit) ? rawFit : explicitRatio ? "cover" : "";

  const styleDecls = [`aspect-ratio: ${formatRatioCss(ratio)}`];
  if (fit) {
    styleDecls.push(`object-fit: ${fit}`);
  }

  const videoProps: Record<string, string | number | boolean> = {
    src,
    class: "md-video-el",
    preload,
    style: `${styleDecls.join("; ")};`,
  };
  if (dims) {
    videoProps.width = dims.width;
    videoProps.height = dims.height;
  }
  if (controls) videoProps.controls = true;
  if (loop) videoProps.loop = true;
  if (muted) videoProps.muted = true;
  if (playsinline) videoProps.playsinline = true;
  if (poster) videoProps.poster = poster;

  const videoEl = h("video", videoProps);
  const frameContent = isShowcase
    ? h(
        "media-video",
        {
          "data-showcase": "true",
          ...(controls ? { "data-controls": "true" } : {}),
        },
        [videoEl],
      )
    : videoEl;

  const caption = typeof properties.caption === "string" ? properties.caption.trim() : "";
  const figureChildren: ElementContent[] = [h("div", { class: "md-video-frame" }, [frameContent])];
  if (caption) {
    figureChildren.push(h("figcaption", { class: "md-media-caption" }, caption));
  }

  return h(
    "figure",
    {
      class: "md-media-figure md-video-figure",
      "data-media-node": "video",
      ...(explicitRatio ? { "data-explicit-ratio": "true" } : {}),
    },
    figureChildren,
  );
}
