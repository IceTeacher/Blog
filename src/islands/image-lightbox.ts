/**
 * 按需加载图片灯箱（仅在文章页且首次点击可缩放图片时动态导入 PhotoSwipe）
 *
 * Why: 避免在无图页面或仅浏览正文时预加载灯箱脚本与样式；
 * 仅当用户真正点击正文图片时才动态导入 PhotoSwipe 模块，保持首屏灯箱开销为 0 KB。
 */

const LIGHTBOX_KEY = "__rainafterLightboxBound";

const CLOSE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M480-424 284-228q-11 11-28 11t-28-11q-11-11-11-28t11-28l196-196-196-196q-11-11-11-28t11-28q11-11 28-11t28 11l196 196 196-196q11-11 28-11t28 11q11 11 11 28t-11 28L536-480l196 196q11 11 11 28t-11 28q-11 11-28 11t-28-11L480-424Z"/></svg>';
const ZOOM_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M340-540h-40q-17 0-28.5-11.5T260-580q0-17 11.5-28.5T300-620h40v-40q0-17 11.5-28.5T380-700q17 0 28.5 11.5T420-660v40h40q17 0 28.5 11.5T500-580q0 17-11.5 28.5T460-540h-40v40q0 17-11.5 28.5T380-460q-17 0-28.5-11.5T340-500v-40Zm40 220q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l224 224q11 11 11 28t-11 28q-11 11-28 11t-28-11L532-372q-30 24-69 38t-83 14Zm0-80q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';

async function openImageInLightbox(clickedImg: HTMLImageElement): Promise<void> {
  const [{ default: PhotoSwipe }] = await Promise.all([import("photoswipe"), import("photoswipe/style.css")]);

  const images = Array.from(document.querySelectorAll<HTMLImageElement>(".custom-md img, #post-cover img"));
  const index = Math.max(0, images.indexOf(clickedImg));

  const dataSource = images.map((img) => ({
    src: img.currentSrc || img.src,
    msrc: img.currentSrc || img.src,
    w: Number(img.naturalWidth || window.innerWidth),
    h: Number(img.naturalHeight || window.innerHeight),
    alt: img.alt,
  }));

  const pswp = new PhotoSwipe({
    dataSource,
    index,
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

  pswp.init();
}

export function initLazyLightbox(): void {
  if (typeof window === "undefined") return;
  const globalStore = window as unknown as Record<string, boolean>;
  if (globalStore[LIGHTBOX_KEY]) return;
  globalStore[LIGHTBOX_KEY] = true;

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    if (!target.matches(".custom-md img, #post-cover img")) return;
    if (target.closest("a")) return;

    event.preventDefault();
    void openImageInLightbox(target);
  });
}

initLazyLightbox();
