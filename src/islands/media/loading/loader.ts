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
let visibilityObserver: IntersectionObserver | null = null;

function rememberLoadedImage(img: HTMLImageElement): void {
  const key = img.currentSrc || img.getAttribute("src") || "";
  if (!key) return;
  if (loadedImageSrcs.size >= MAX_CACHED_SRCS && !loadedImageSrcs.has(key)) {
    const oldest = loadedImageSrcs.values().next().value;
    if (oldest) loadedImageSrcs.delete(oldest);
  }
  loadedImageSrcs.add(key);
}

function isKnownLoadedImage(img: HTMLImageElement): boolean {
  const srcAttr = img.getAttribute("src") || "";
  return Boolean((img.currentSrc && loadedImageSrcs.has(img.currentSrc)) || (srcAttr && loadedImageSrcs.has(srcAttr)));
}

function getVisibilityObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  if (visibilityObserver) return visibilityObserver;

  visibilityObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const isStillLoading = el.dataset.imgShimmer === "loading" || el.dataset.imgState === "loading";
        if (!isStillLoading) {
          visibilityObserver?.unobserve(el);
          delete el.dataset.imgInView;
          continue;
        }
        if (entry.isIntersecting) {
          el.dataset.imgInView = "true";
        } else {
          delete el.dataset.imgInView;
        }
      }
    },
    { rootMargin: "150px 0px" },
  );

  return visibilityObserver;
}

function observeLoadingTarget(el: HTMLElement, isEager: boolean): void {
  if (isEager) {
    el.dataset.imgInView = "true";
    return;
  }
  const observer = getVisibilityObserver();
  if (!observer) {
    el.dataset.imgInView = "true";
    return;
  }
  observer.observe(el);
}

function unobserveLoadingTarget(el: HTMLElement): void {
  delete el.dataset.imgInView;
  visibilityObserver?.unobserve(el);
}

function markContainerState(container: HTMLElement, state: "loaded" | "error", shouldReveal: boolean): void {
  container.dataset.imgShimmer = state;
  unobserveLoadingTarget(container);
  if (shouldReveal && state === "loaded") {
    container.dataset.imgReveal = "true";
  } else {
    delete container.dataset.imgReveal;
  }
}

function markBareImageState(img: HTMLImageElement, state: "loaded" | "error", shouldReveal: boolean): void {
  img.dataset.imgState = state;
  unobserveLoadingTarget(img);
  if (shouldReveal && state === "loaded") {
    img.dataset.imgReveal = "true";
  } else {
    delete img.dataset.imgReveal;
  }
}

function bindContainerShimmer(container: HTMLElement): void {
  if (container.dataset.imgShimmer === "loaded" || container.dataset.imgShimmer === "error") {
    unobserveLoadingTarget(container);
    return;
  }

  const img = container.querySelector<HTMLImageElement>("img");
  if (!img) return;

  if (img.complete) {
    if (img.naturalWidth > 0) rememberLoadedImage(img);
    markContainerState(container, img.naturalWidth > 0 ? "loaded" : "error", false);
    return;
  }

  // Why: 站内回退到已浏览过的列表页时，浏览器内存缓存已就绪但新挂载的列表封面 loading="lazy" 节点尚未完成首帧判定；
  // 仅对文章列表卡片封面（非正文懒加载大图）且命中会话已加载集合的图片立即升格为 loaded，杜绝回退列表时邻近卡片闪回暗色骨架。
  if (container.closest("article[data-vt-post]") && isKnownLoadedImage(img)) {
    img.loading = "eager";
    img.decoding = "sync";
    markContainerState(container, "loaded", false);
    return;
  }

  observeLoadingTarget(container, img.getAttribute("loading") === "eager");

  if (img.dataset.imgObserved === "1") return;
  img.dataset.imgObserved = "1";

  const onLoad = () => {
    rememberLoadedImage(img);
    markContainerState(container, "loaded", true);
  };
  const onError = () => markContainerState(container, "error", false);
  img.addEventListener("load", onLoad, { once: true });
  img.addEventListener("error", onError, { once: true });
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

  const onLoad = () => {
    rememberLoadedImage(img);
    markBareImageState(img, "loaded", true);
  };
  const onError = () => markBareImageState(img, "error", false);
  img.addEventListener("load", onLoad, { once: true });
  img.addEventListener("error", onError, { once: true });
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
