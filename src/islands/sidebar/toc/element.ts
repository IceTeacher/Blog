import { updateIndicator } from "./indicator";
import { AnchorNavigation } from "./navigation";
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
  private navigation = new AnchorNavigation();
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
  private frame: number | null = null;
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

  private deactivate(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.activeController?.abort();
    this.activeController = null;
    if (this.initTimer !== null) {
      window.clearTimeout(this.initTimer);
      this.initTimer = null;
    }
    this.navigation.clear();
    for (const entry of this.tocEntries) {
      entry.classList.remove(this.visibleClass);
    }
    this.headingIdxMap.clear();
    this.sectionIdxMap = new WeakMap<Element, number>();
    this.headings = [];
    this.sections = [];
    this.tocEntries = [];
    this.active = [];
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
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
        if (entry.isIntersecting && this.navigation.target === this.headings[idx]) {
          this.navigation.clear();
        }
      }
    }

    if (!this.active.includes(true)) {
      this.fallback();
    }
    this.update();
  };

  private update() {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!this.isConnected || !this.mediaQuery?.matches) return;
      updateIndicator(
        this,
        this.tocEl,
        this.activeIndicator,
        this.active,
        this.sections,
        this.tocEntries,
        this.navigation.target,
      );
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

  private handleAnchorClick = (event: Event) =>
    this.navigation.select(event, this.headingIdxMap, this.active, this.headings, () => this.update());
}

export function registerTableOfContents(): void {
  if (typeof customElements !== "undefined" && !customElements.get("table-of-contents")) {
    customElements.define("table-of-contents", TableOfContentsElement);
  }
}

registerTableOfContents();
