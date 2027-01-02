/**
 * 文章目录高亮与联动滚动群岛（<table-of-contents>）
 *
 * Why:
 * 1. 仅在桌面 2XL 宽屏（`min-width: 1536px`，与 MainGridLayout `2xl:block` 严格一致）时激活观察器，
 *    在移动端与常规笔记本视口下完全休眠，彻底消除隐藏状态下滚屏触发的 80ms 强迫同步重排；
 * 2. 激活态使用 IntersectionObserver 追踪 `<section>`，并在单次 rAF 内先批量完成所有几何读再统一写入样式，
 *    杜绝 Read-Write-Read 布局抖动，并在卸载或缩窄视口时自动释放全部监听器。
 */
import { resolveActiveHeadingRange } from "@utils/content/toc";

const TOC_DESKTOP_MEDIA_QUERY = "(min-width: 1536px)";
const ANCHOR_NAV_FALLBACK_TIMEOUT_MS = 800;

export class TableOfContentsElement extends HTMLElement {
  private tocEl: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private mediaQuery: MediaQueryList | null = null;
  private anchorNavTarget: HTMLElement | null = null;
  private anchorNavTimer: number | null = null;
  private initTimer: number | null = null;
  private headingIdxMap = new Map<string, number>();
  private sectionIdxMap = new WeakMap<Element, number>();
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
      this.initTimer = window.setTimeout(start, isVtRunning ? 360 : 400);
    } else {
      this.init();
    }
  }

  private clearAnchorNavTarget(): void {
    this.anchorNavTarget = null;
    if (this.anchorNavTimer !== null) {
      window.clearTimeout(this.anchorNavTimer);
      this.anchorNavTimer = null;
    }
  }

  private deactivate(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.activeController?.abort();
    this.activeController = null;
    if (this.initTimer !== null) {
      window.clearTimeout(this.initTimer);
      this.initTimer = null;
    }
    this.clearAnchorNavTarget();
    for (const entry of this.tocEntries) {
      entry.classList.remove(this.visibleClass);
    }
    this.headingIdxMap.clear();
    this.sectionIdxMap = new WeakMap<Element, number>();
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

    this.tocEntries.forEach((entry, idx) => {
      const id = decodeURIComponent(entry.hash.substring(1));
      const heading = document.getElementById(id);
      const section = heading?.parentElement;
      if (heading instanceof HTMLElement && section instanceof HTMLElement) {
        this.headings[idx] = heading;
        this.sections[idx] = section;
        this.headingIdxMap.set(id, idx);
        this.sectionIdxMap.set(section, idx);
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
      const idx = this.sectionIdxMap.get(entry.target);
      if (idx !== undefined) {
        this.active[idx] = entry.isIntersecting;
        if (entry.isIntersecting && this.anchorNavTarget === this.headings[idx]) {
          this.clearAnchorNavTarget();
        }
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
    let range = resolveActiveHeadingRange(this.active);

    // Why: 当正文全部滚出视口上方（如进入评论区）时，仅在渲染阶段兜底高亮末项，
    // 绝不回写 `this.active[lastIdx] = true`，防止用户跳回前文后因末节未触发 IO 离开而永久锁死末项；
    // 同时通过末节几何位置判定，避免顶部封面/导语尚未滚入首节时仅凭 scrollY > 0 误高亮末项。
    if (!range && this.sections.length > 0 && this.tocEntries.length > 0) {
      const lastIdx = this.tocEntries.length - 1;
      const lastSection = this.sections[lastIdx];
      if (lastSection && lastSection.getBoundingClientRect().bottom <= 0) {
        range = { min: lastIdx, max: lastIdx };
      }
    }

    for (let i = 0; i < this.tocEntries.length; i++) {
      const entry = this.tocEntries[i];
      if (!entry) continue;
      entry.classList.toggle(this.visibleClass, range !== null && i >= range.min && i <= range.max);
    }

    if (!range) return;
    const topmost = this.tocEntries[range.min];
    const bottommost = this.tocEntries[range.max];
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
      } else if (rect.top > window.innerHeight) {
        break;
      }
    }
  }

  private handleAnchorClick = (event: Event): void => {
    const anchor = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement);
    if (!anchor) return;
    const id = decodeURIComponent(anchor.hash.substring(1));
    const idx = this.headingIdxMap.get(id);
    this.clearAnchorNavTarget();
    if (idx === undefined) return;
    // Why: 若点击目标所在章节当前已在视口内，IntersectionObserver 不会重复触发 isIntersecting=true，
    // 直接跳过加锁避免目录跟随滚动被永久卡死；未相交时加锁并设超时兜底释放且触发刷新。
    if (this.active[idx]) return;
    this.anchorNavTarget = this.headings[idx] ?? null;
    if (this.anchorNavTarget) {
      this.anchorNavTimer = window.setTimeout(() => {
        this.clearAnchorNavTarget();
        this.update();
      }, ANCHOR_NAV_FALLBACK_TIMEOUT_MS);
    }
  };
}

export function registerTableOfContents(): void {
  if (typeof customElements !== "undefined" && !customElements.get("table-of-contents")) {
    customElements.define("table-of-contents", TableOfContentsElement);
  }
}

registerTableOfContents();
