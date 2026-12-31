/**
 * 文章目录高亮与联动滚动群岛（<table-of-contents>）
 *
 * Why:
 * 1. 仅在桌面 2XL 宽屏（`min-width: 1536px`，与 MainGridLayout `2xl:block` 严格一致）时激活观察器，
 *    在移动端与常规笔记本视口下完全休眠，彻底消除隐藏状态下滚屏触发的 80ms 强迫同步重排；
 * 2. 激活态使用 IntersectionObserver 追踪 `<section>`，并在单次 rAF 内先批量完成所有几何读再统一写入样式，
 *    杜绝 Read-Write-Read 布局抖动，并在卸载或缩窄视口时自动释放全部监听器。
 */
const TOC_DESKTOP_MEDIA_QUERY = "(min-width: 1536px)";

export class TableOfContentsElement extends HTMLElement {
  private tocEl: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private mediaQuery: MediaQueryList | null = null;
  private anchorNavTarget: HTMLElement | null = null;
  private headingIdxMap = new Map<string, number>();
  private headings: HTMLElement[] = [];
  private sections: HTMLElement[] = [];
  private tocEntries: HTMLAnchorElement[] = [];
  private active: boolean[] = [];
  private activeIndicator: HTMLElement | null = null;
  private abortController: AbortController | null = null;
  private activeController: AbortController | null = null;
  private rafScheduled = false;
  private lastIndicatorTop = Number.NaN;
  private lastIndicatorHeight = Number.NaN;
  private readonly visibleClass = "visible";

  connectedCallback(): void {
    this.cleanup();
    this.abortController = new AbortController();

    this.mediaQuery = typeof window.matchMedia === "function" ? window.matchMedia(TOC_DESKTOP_MEDIA_QUERY) : null;
    if (this.mediaQuery) {
      this.mediaQuery.addEventListener("change", this.handleViewportChange, {
        signal: this.abortController.signal,
      });
      if (!this.mediaQuery.matches) {
        return;
      }
    }

    this.scheduleInit();
  }

  disconnectedCallback(): void {
    this.cleanup();
  }

  private handleViewportChange = (event: MediaQueryListEvent): void => {
    if (event.matches) {
      this.scheduleInit();
    } else {
      this.deactivate();
    }
  };

  private scheduleInit(): void {
    if (this.observer) return;
    const proseEl = document.querySelector(".prose");

    // 等待入场动画或共享视图过渡结束后再初始化目录，避免在切页快照瞬间同步调用 getBoundingClientRect() 强迫全量回流
    const isVtRunning = document.documentElement.classList.contains("vt-cover-active");
    if (isVtRunning || (proseEl && getComputedStyle(proseEl).animationName !== "none")) {
      let initialized = false;
      const start = () => {
        if (initialized || !this.isConnected) return;
        if (this.mediaQuery && !this.mediaQuery.matches) return;
        initialized = true;
        this.init();
      };
      if (proseEl && !isVtRunning) {
        proseEl.addEventListener("animationend", start, {
          once: true,
          signal: this.abortController?.signal,
        });
      }
      window.setTimeout(start, isVtRunning ? 360 : 400);
    } else {
      this.init();
    }
  }

  private deactivate(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.activeController?.abort();
    this.activeController = null;
    this.headingIdxMap.clear();
    this.headings = [];
    this.sections = [];
    this.tocEntries = [];
    this.active = [];
    this.rafScheduled = false;
    this.lastIndicatorTop = Number.NaN;
    this.lastIndicatorHeight = Number.NaN;
  }

  private cleanup(): void {
    this.deactivate();
    this.abortController?.abort();
    this.abortController = null;
    this.mediaQuery = null;
  }

  private init(): void {
    this.deactivate();
    this.tocEl = document.getElementById("toc-inner-wrapper");
    if (!this.tocEl) return;

    this.activeIndicator = this.querySelector<HTMLElement>("#active-indicator");
    this.tocEntries = Array.from(this.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
    if (this.tocEntries.length === 0) return;

    this.activeController = new AbortController();
    this.tocEl.addEventListener("click", this.handleAnchorClick, {
      capture: true,
      signal: this.activeController.signal,
    });

    this.sections = [];
    this.headings = [];
    this.headingIdxMap.clear();

    this.tocEntries.forEach((entry, idx) => {
      const id = decodeURIComponent(entry.hash.substring(1));
      const heading = document.getElementById(id);
      const section = heading?.parentElement;
      if (heading instanceof HTMLElement && section instanceof HTMLElement) {
        this.headings[idx] = heading;
        this.sections[idx] = section;
        this.headingIdxMap.set(id, idx);
      }
    });

    this.active = Array.from({ length: this.tocEntries.length }, () => false);
    this.observer = new IntersectionObserver(this.markVisibleSection, { threshold: 0 });
    for (const section of this.sections) {
      if (section) this.observer.observe(section);
    }

    this.fallback();
    this.update();
  }

  private markVisibleSection = (entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const id = entry.target.children[0]?.getAttribute("id");
      const idx = id ? this.headingIdxMap.get(id) : undefined;
      if (idx !== undefined) {
        this.active[idx] = entry.isIntersecting;
      }
      if (entry.isIntersecting && this.anchorNavTarget === entry.target.firstChild) {
        this.anchorNavTarget = null;
      }
    }

    if (!this.active.includes(true)) {
      this.fallback();
    }
    this.update();
  };

  /**
   * 合并高亮与目录联动滚动为单次「批量类更新 -> 批量几何读 -> 批量样式写」，彻底避免 Read-Write-Read 布局抖动
   */
  private flushVisualUpdate(): void {
    let min = this.active.length - 1;
    let max = 0;
    let hasActive = false;

    for (let i = 0; i < this.active.length; i++) {
      const entry = this.tocEntries[i];
      if (!entry) continue;
      if (this.active[i]) {
        entry.classList.add(this.visibleClass);
        min = Math.min(min, i);
        max = Math.max(max, i);
        hasActive = true;
      } else {
        entry.classList.remove(this.visibleClass);
      }
    }

    if (!hasActive && window.scrollY > 0 && this.tocEntries.length > 0) {
      const lastIdx = this.tocEntries.length - 1;
      this.tocEntries[lastIdx]?.classList.add(this.visibleClass);
      min = lastIdx;
      max = lastIdx;
      hasActive = true;
    }

    if (!hasActive) return;
    const topmost = this.tocEntries[min];
    const bottommost = this.tocEntries[max];
    if (!topmost || !bottommost) return;

    // 1. 统一几何读取阶段（绝不穿插 DOM 写入）
    const parentRect = this.activeIndicator ? this.getBoundingClientRect() : null;
    const topRect = topmost.getBoundingClientRect();
    const bottomRect = bottommost.getBoundingClientRect();
    const shouldScrollToc = !this.anchorNavTarget && Boolean(this.tocEl);
    const tocHeight = shouldScrollToc && this.tocEl ? this.tocEl.clientHeight : 0;
    const topmostOffsetTop = shouldScrollToc ? topmost.offsetTop : 0;
    const bottommostOffsetTop = shouldScrollToc ? bottommost.offsetTop : 0;

    // 2. 统一写入阶段
    if (this.activeIndicator && parentRect) {
      const top = topRect.top - parentRect.top;
      const height = bottomRect.bottom - topRect.top;
      if (top !== this.lastIndicatorTop || height !== this.lastIndicatorHeight) {
        this.lastIndicatorTop = top;
        this.lastIndicatorHeight = height;
        this.activeIndicator.style.top = `${top}px`;
        this.activeIndicator.style.height = `${height}px`;
      }
    }

    if (shouldScrollToc && this.tocEl) {
      const targetTop =
        bottomRect.bottom - topRect.top < 0.9 * tocHeight
          ? topmostOffsetTop - 32
          : bottommostOffsetTop - tocHeight * 0.8;
      this.tocEl.scrollTo({ top: targetTop, left: 0, behavior: "smooth" });
    }
  }

  private update(): void {
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    requestAnimationFrame(() => {
      this.rafScheduled = false;
      if (!this.isConnected || (this.mediaQuery && !this.mediaQuery.matches)) return;
      this.flushVisualUpdate();
    });
  }

  private fallback(): void {
    let foundVisible = false;
    for (let i = 0; i < this.sections.length; i++) {
      const section = this.sections[i];
      if (!section) continue;
      const rect = section.getBoundingClientRect();
      const inView =
        (rect.top > 0 && rect.top < window.innerHeight) ||
        (rect.bottom > 0 && rect.bottom < window.innerHeight) ||
        (rect.top < 0 && rect.bottom > window.innerHeight);

      if (inView) {
        this.active[i] = true;
        foundVisible = true;
      } else if (rect.top > window.innerHeight) {
        break;
      }
    }

    if (!foundVisible && window.scrollY > 0 && this.sections.length > 0) {
      const distanceToBottom = document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
      if (distanceToBottom < window.innerHeight * 0.5) {
        this.active[this.sections.length - 1] = true;
      }
    }
  }

  private handleAnchorClick = (event: Event): void => {
    const anchor = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement);
    if (!anchor) return;
    const id = decodeURIComponent(anchor.hash.substring(1));
    const idx = this.headingIdxMap.get(id);
    this.anchorNavTarget = idx !== undefined ? (this.headings[idx] ?? null) : null;
  };
}

export function registerTableOfContents(): void {
  if (typeof customElements !== "undefined" && !customElements.get("table-of-contents")) {
    customElements.define("table-of-contents", TableOfContentsElement);
  }
}

registerTableOfContents();
