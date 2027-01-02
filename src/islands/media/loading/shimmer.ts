let visibilityObserver: IntersectionObserver | null = null;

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

/** 仅对首屏或即将进入视口的图片启用加载动画。 */
export function observeLoadingTarget(el: HTMLElement, isEager: boolean): void {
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

/** 图片结束加载后移除对应的可见性观察。 */
export function unobserveLoadingTarget(el: HTMLElement): void {
  delete el.dataset.imgInView;
  visibilityObserver?.unobserve(el);
}

/** 图片完成后停止容器占位动画。 */
export function markContainerState(container: HTMLElement, state: "loaded" | "error", shouldReveal: boolean): void {
  container.dataset.imgShimmer = state;
  unobserveLoadingTarget(container);
  if (shouldReveal && state === "loaded") {
    container.dataset.imgReveal = "true";
  } else {
    delete container.dataset.imgReveal;
  }
}

/** 同步正文裸图的占位与显示状态。 */
export function markBareImageState(img: HTMLImageElement, state: "loaded" | "error", shouldReveal: boolean): void {
  img.dataset.imgState = state;
  unobserveLoadingTarget(img);
  if (shouldReveal && state === "loaded") {
    img.dataset.imgReveal = "true";
  } else {
    delete img.dataset.imgReveal;
  }
}
