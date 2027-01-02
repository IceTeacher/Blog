/**
 * 按需加载图片灯箱（仅在文章页且首次点击可缩放图片时动态导入 PhotoSwipe 与其样式）
 *
 * Why: 使用 `?url` 获取 PhotoSwipe 样式地址并在点击时才动态插入 `<link>`，
 * 避免 Vite 将动态 `import("photoswipe/style.css")` 提升为 `<head>` 渲染阻塞 CSS，
 * 真正保持首屏灯箱 CSS + JS 开销均为 0 KB。
 */

import photoswipeCssUrl from "photoswipe/style.css?url";

let photoswipeCssPromise: Promise<void> | null = null;

/** 首次打开灯箱时请求样式。 */
export function ensurePhotoswipeStylesheet(): Promise<void> {
  if (typeof document === "undefined" || !document.head) return Promise.resolve();
  const existing = document.head.querySelector<HTMLLinkElement>('link[data-pswp-css="true"]');
  if (existing && photoswipeCssPromise) return photoswipeCssPromise;
  if (existing) return Promise.resolve();

  photoswipeCssPromise = new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = photoswipeCssUrl;
    link.dataset.pswpCss = "true";
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener(
      "error",
      () => {
        photoswipeCssPromise = null;
        link.remove();
        resolve();
      },
      { once: true },
    );
    document.head.appendChild(link);
  });
  return photoswipeCssPromise;
}

export const CLOSE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M480-424 284-228q-11 11-28 11t-28-11q-11-11-11-28t11-28l196-196-196-196q-11-11-11-28t11-28q11-11 28-11t28 11l196 196 196-196q11-11 28-11t28 11q11 11 11 28t-11 28L536-480l196 196q11 11 11 28t-11 28q-11 11-28 11t-28-11L480-424Z"/></svg>';
export const ZOOM_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M340-540h-40q-17 0-28.5-11.5T260-580q0-17 11.5-28.5T300-620h40v-40q0-17 11.5-28.5T380-700q17 0 28.5 11.5T420-660v40h40q17 0 28.5 11.5T500-580q0 17-11.5 28.5T460-540h-40v40q0 17-11.5 28.5T380-460q-17 0-28.5-11.5T340-500v-40Zm40 220q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l224 224q11 11 11 28t-11 28q-11 11-28 11t-28-11L532-372q-30 24-69 38t-83 14Zm0-80q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';

/** 优先采用原图的固有比例。 */
export function resolveLightboxDimensions(
  img: HTMLImageElement,
  thumbSrc: string,
  fullSrc: string,
): { w: number; h: number } {
  const fullW = Number.parseInt(img.dataset.fullWidth ?? "", 10);
  const fullH = Number.parseInt(img.dataset.fullHeight ?? "", 10);
  if (fullSrc !== thumbSrc && fullW > 0 && fullH > 0) {
    return { w: fullW, h: fullH };
  }

  const attrW = Number.parseInt(img.getAttribute("width") ?? "", 10);
  const attrH = Number.parseInt(img.getAttribute("height") ?? "", 10);
  if (fullSrc !== thumbSrc && attrW > 0 && attrH > 0) {
    return { w: attrW, h: attrH };
  }

  return {
    w: Number(img.naturalWidth || window.innerWidth),
    h: Number(img.naturalHeight || window.innerHeight),
  };
}
