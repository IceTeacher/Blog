/**
 * 展示型视频视口懒播与离屏暂停群岛（<media-video>）
 *
 * Why:
 * 1. `::video{preset="showcase"}` 不在 HTML 中直接写原生 `autoplay`（避免浏览器忽略 `preload`
 *    在首屏立刻并发拖取多条 1080P60 视频流挤占带宽），改由本群岛通过模块级共享单例
 *    `IntersectionObserver` 仅在视频接近/进入视口时播放、离屏立即暂停释放 GPU 解码；
 * 2. 严格遵守 `prefers-reduced-motion: reduce`：减弱动态模式下不自动播放并回退展示原生 `controls`；
 * 3. 在 ClientRouter 原地壳层换页重建 `<video>` 节点或页面卸载时自动接管与释放监听，零内存泄漏。
 */

let sharedVideoObserver: IntersectionObserver | null = null;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function getSharedVideoObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  if (sharedVideoObserver) return sharedVideoObserver;

  sharedVideoObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const host = entry.target as MediaVideoElement;
        host.handleIntersection(entry.isIntersecting);
      }
    },
    { rootMargin: "150px 0px", threshold: 0.01 },
  );
  return sharedVideoObserver;
}

export class MediaVideoElement extends HTMLElement {
  private isInView = false;

  connectedCallback(): void {
    this.syncVideo();
  }

  disconnectedCallback(): void {
    this.isInView = false;
    sharedVideoObserver?.unobserve(this);
    const video = this.querySelector<HTMLVideoElement>("video");
    if (video && !video.paused) {
      video.pause();
    }
  }

  /**
   * 同步当前 `<video>` 节点的视口观察与静音播控状态（兼容 ClientRouter 原地换页重建媒体节点）
   */
  syncVideo(): void {
    const video = this.querySelector<HTMLVideoElement>("video");
    if (!video || this.dataset.showcase !== "true") return;

    if (prefersReducedMotion()) {
      video.pause();
      video.controls = true;
      return;
    }

    video.muted = true;
    const observer = getSharedVideoObserver();
    if (!observer) {
      void video.play().catch(() => {});
      return;
    }
    observer.unobserve(this);
    observer.observe(this);
    if (this.isInView) {
      void video.play().catch(() => {});
    }
  }

  /** @internal 供共享视口观察器驱动按需播停 */
  handleIntersection(isIntersecting: boolean): void {
    this.isInView = isIntersecting;
    const video = this.querySelector<HTMLVideoElement>("video");
    if (!video) return;

    if (isIntersecting) {
      if (prefersReducedMotion()) {
        video.controls = true;
        if (video.preload === "none") {
          video.preload = "metadata";
        }
        return;
      }
      video.muted = true;
      void video.play().catch(() => {});
    } else if (!video.paused) {
      video.pause();
    }
  }
}

export function registerMediaVideo(): void {
  if (typeof customElements !== "undefined" && !customElements.get("media-video")) {
    customElements.define("media-video", MediaVideoElement);
  }
}

registerMediaVideo();
