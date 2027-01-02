import { ensurePhotoswipeStylesheet, resolveLightboxDimensions, CLOSE_SVG, ZOOM_SVG } from "./photoswipe";
let activeOpenSeq = 0;
let activeLightbox: { close: () => void } | null = null;
/**
 * 打开 PhotoSwipe 灯箱并严格按需加载当前查看的原图
 *
 * Why: PhotoSwipe 5 默认 `preload: [1, 2]` 会一次性拉取前 1 + 当前 + 后 2 共 4 张原图，
 * 且即便设为 `preload: [0, 0]`，其 `MainScroll` 仍会在打开时为相邻的 `curr-1`/`curr+1`
 * 两个 `itemHolders` 调用 `slide.append() -> content.load(false)` 并发请求 3 张原图。
 * 此处结合 `preload: [0, 0]`、`contentLoad` 拦截非当前索引与 `change` 切图后按需 `load() + content.append()`，
 * 既保留左右滑动/方向键切图体验，又严格保证每次仅请求当前展示的那 1 张原图。
 */
export async function openImageInLightbox(clickedImg: HTMLImageElement): Promise<void> {
  if (!clickedImg.isConnected || !document.contains(clickedImg)) return;

  const seq = ++activeOpenSeq;
  const [{ default: PhotoSwipe }] = await Promise.all([import("photoswipe"), ensurePhotoswipeStylesheet()]);

  // Why: 异步加载 PhotoSwipe 期间若发生连续双击或 ClientRouter 切页卸载，丢弃过时打开请求，
  // 杜绝多实例叠加或在新文章中弹出旧灯箱。
  if (seq !== activeOpenSeq || !clickedImg.isConnected || !document.contains(clickedImg)) return;

  const images = Array.from(
    document.querySelectorAll<HTMLImageElement>(".custom-md img, #post-cover img:not([data-vt-cover-bridge])"),
  );
  const index = images.indexOf(clickedImg);
  if (index < 0) return;

  activeLightbox?.close();

  const dataSource = images.map((img) => {
    const thumbSrc = img.currentSrc || img.src;
    const fullSrc = img.dataset.fullSrc || thumbSrc;
    const { w, h } = resolveLightboxDimensions(img, thumbSrc, fullSrc);
    return {
      src: fullSrc,
      msrc: thumbSrc,
      w,
      h,
      alt: img.alt,
    };
  });

  const pswp = new PhotoSwipe({
    dataSource,
    index,
    preload: [0, 0],
    preloadFirstSlide: false,
    closeSVG: CLOSE_SVG,
    zoomSVG: ZOOM_SVG,
    padding: { top: 20, bottom: 20, left: 20, right: 20 },
    wheelToZoom: true,
    arrowPrev: false,
    arrowNext: false,
    imageClickAction: "close",
    tapAction: "close",
    doubleTapAction: "zoom",
  });

  activeLightbox = pswp;
  pswp.on("destroy", () => {
    if (activeLightbox === pswp) {
      activeLightbox = null;
    }
  });

  pswp.on("contentLoad", (event) => {
    if (event.content.index !== pswp.currIndex) {
      event.preventDefault();
    }
  });

  pswp.on("change", () => {
    const currSlide = pswp.currSlide;
    if (!currSlide || currSlide.content.element) return;
    currSlide.load();
    currSlide.updateContentSize(true);
    currSlide.content.append();
  });

  pswp.init();
}
