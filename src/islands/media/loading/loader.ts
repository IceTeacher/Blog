import { unobserveLoadingTarget, markBareImageState, markContainerState, observeLoadingTarget } from "./shimmer";
/**
 * 全站图片加载状态协调器（视口感知的斜向扫光动画启停与完成淡入）
 *
 * Why:
 * 1. 首屏已命中浏览器缓存的图片（`complete && naturalWidth > 0`）必须同步标为 `loaded` 且不触发淡入，
 *    避免出现一帧骨架闪烁；
 * 2. 视口感知门控（`data-img-in-view="true"`）：仅对接近或进入视口的未加载图片启用扫光动画，
 *    避免首页下方卡片与长文折叠以下数十张 `loading="lazy"` 图片在后台空转无限动画、拖慢切页帧率；
 * 3. 加载结束或报错立即释放扫光动画与背景底色，避免透明 SVG/PNG 透底。
 */

const IMAGE_LOADER_KEY = "__rainafterImageLoaderInitialized";
const MAX_CACHED_SRCS = 200;
const loadedImageSrcs = new Set<string>();

function rememberKey(key: string): void {
  if (!key) return;
  if (loadedImageSrcs.size >= MAX_CACHED_SRCS && !loadedImageSrcs.has(key)) {
    const oldest = loadedImageSrcs.values().next().value;
    if (oldest) loadedImageSrcs.delete(oldest);
  }
  loadedImageSrcs.add(key);
}

function rememberLoadedImage(img: HTMLImageElement): void {
  // Why: 响应式 `srcset` 图片在桌面 1x 下 `currentSrc` 为 320w，而新挂载 DOM 选源前仅 `src` 回退属性（640w）可读；
  // 同时记录两者，确保返回列表页首轮同步检查时桌面 1x 与移动端均可命中已加载集合。
  rememberKey(img.currentSrc || "");
  rememberKey(img.getAttribute("src") || "");
}

function isKnownLoadedImage(img: HTMLImageElement): boolean {
  const srcAttr = img.getAttribute("src") || "";
  return Boolean((img.currentSrc && loadedImageSrcs.has(img.currentSrc)) || (srcAttr && loadedImageSrcs.has(srcAttr)));
}

function bindContainerShimmer(container: HTMLElement): void {
  if (container.dataset.imgShimmer === "loaded" || container.dataset.imgShimmer === "error") {
    unobserveLoadingTarget(container);
    return;
  }

  const img = container.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
  if (!img) return;

  if (img.complete) {
    if (img.naturalWidth > 0) rememberLoadedImage(img);
    markContainerState(container, img.naturalWidth > 0 ? "loaded" : "error", false);
    return;
  }

  // Why: 站内回退到已浏览过的列表页时，浏览器缓存已就绪但新挂载的 loading="lazy" 节点尚未完成首帧判定；
  // 先升格为 eager + sync 并检查同步缓存命中；若仍未完成（如关闭浏览器缓存或缓存已驱逐），
  // 给予 80ms 宽限期避免有缓存时闪出骨架，超时仍未完成则正常开启扫光占位而非留下永久空白。
  const isKnownCardCover = Boolean(container.closest("article[data-vt-post]") && isKnownLoadedImage(img));
  if (isKnownCardCover) {
    img.loading = "eager";
    img.decoding = "sync";
    if (img.complete && img.naturalWidth > 0) {
      delete container.dataset.imgGrace;
      markContainerState(container, "loaded", false);
      return;
    }
  }

  if (img.dataset.imgObserved === "1") return;
  img.dataset.imgObserved = "1";

  let shimmerGraceTimer: number | null = null;
  if (isKnownCardCover) {
    container.dataset.imgGrace = "true";
    shimmerGraceTimer = window.setTimeout(() => {
      shimmerGraceTimer = null;
      delete container.dataset.imgGrace;
      if (container.isConnected && container.dataset.imgShimmer === "loading" && !img.complete) {
        observeLoadingTarget(container, false);
      }
    }, 80);
  } else {
    observeLoadingTarget(container, img.getAttribute("loading") === "eager");
  }

  const clearGraceTimer = () => {
    delete container.dataset.imgGrace;
    if (shimmerGraceTimer !== null) {
      window.clearTimeout(shimmerGraceTimer);
      shimmerGraceTimer = null;
    }
  };
  const cleanupListeners = () => {
    img.removeEventListener("load", onLoad);
    img.removeEventListener("error", onError);
  };
  const onLoad = () => {
    cleanupListeners();
    const withinGrace = shimmerGraceTimer !== null;
    clearGraceTimer();
    rememberLoadedImage(img);
    markContainerState(container, "loaded", !withinGrace);
  };
  const onError = () => {
    cleanupListeners();
    clearGraceTimer();
    markContainerState(container, "error", false);
  };
  img.addEventListener("load", onLoad);
  img.addEventListener("error", onError);
}

function bindBareImageShimmer(img: HTMLImageElement): void {
  if (img.dataset.imgState === "loaded" || img.dataset.imgState === "error") {
    unobserveLoadingTarget(img);
    return;
  }

  if (img.complete) {
    if (img.naturalWidth > 0) rememberLoadedImage(img);
    markBareImageState(img, img.naturalWidth > 0 ? "loaded" : "error", false);
    return;
  }

  observeLoadingTarget(img, img.getAttribute("loading") === "eager");

  if (img.dataset.imgObserved === "1") return;
  img.dataset.imgObserved = "1";

  const cleanupListeners = () => {
    img.removeEventListener("load", onLoad);
    img.removeEventListener("error", onError);
  };
  const onLoad = () => {
    cleanupListeners();
    rememberLoadedImage(img);
    markBareImageState(img, "loaded", true);
  };
  const onError = () => {
    cleanupListeners();
    markBareImageState(img, "error", false);
  };
  img.addEventListener("load", onLoad);
  img.addEventListener("error", onError);
}

/**
 * 同步指定 DOM 子树内全部容器型图片与正文裸图的加载态
 */
export function syncImagesInRoot(root: ParentNode = document): void {
  const containers = root.querySelectorAll<HTMLElement>("[data-img-shimmer]");
  for (const container of containers) {
    bindContainerShimmer(container);
  }

  const bareImages = root.querySelectorAll<HTMLImageElement>("img[data-img-state]");
  for (const img of bareImages) {
    bindBareImageShimmer(img);
  }
}

export function initImageLoader(): void {
  if (typeof window === "undefined") return;
  const store = window as unknown as Record<string, boolean>;
  if (store[IMAGE_LOADER_KEY]) {
    syncImagesInRoot(document);
    return;
  }
  store[IMAGE_LOADER_KEY] = true;

  syncImagesInRoot(document);
  document.addEventListener("astro:page-load", () => {
    syncImagesInRoot(document);
  });
}
