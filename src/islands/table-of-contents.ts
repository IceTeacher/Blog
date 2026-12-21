/**
 * 文章目录高亮与联动滚动群岛（<table-of-contents>）
 *
 * Why: 使用 IntersectionObserver 追踪 remark-sectionize 生成的 `<section>` 区域，
 * 避免 scroll 事件中频繁触发全量标题布局重排，并在页面卸载时释放全部监听器。
 */
export class TableOfContentsElement extends HTMLElement {
  private tocEl: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private anchorNavTarget: HTMLElement | null = null;
  private headingIdxMap = new Map<string, number>();
  private headings: HTMLElement[] = [];
  private sections: HTMLElement[] = [];
  private tocEntries: HTMLAnchorElement[] = [];
  private active: boolean[] = [];
  private activeIndicator: HTMLElement | null = null;
  private abortController: AbortController | null = null;
  private readonly visibleClass = "visible";

  connectedCallback(): void {
    this.cleanup();
    this.abortController = new AbortController();
    const proseEl = document.querySelector(".prose");

    // 等待入场动画或共享视图过渡结束后再初始化目录，避免在切页快照瞬间同步调用 getBoundingClientRect() 强迫全量回流
    const isVtRunning = document.documentElement.classList.contains("vt-cover-active");
    if (isVtRunning || (proseEl && getComputedStyle(proseEl).animationName !== "none")) {
      let initialized = false;
      const start = () => {
        if (initialized || !this.isConnected) return;
        initialized = true;
        this.init();
      };
      if (proseEl && !isVtRunning) {
        proseEl.addEventListener("animationend", start, {
          once: true,
          signal: this.abortController.signal,
        });
      }
      window.setTimeout(start, isVtRunning ? 360 : 400);
    } else {
      this.init();
    }
  }

  disconnectedCallback(): void {
    this.cleanup();
  }

  private cleanup(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.abortController?.abort();
    this.abortController = null;
    this.headingIdxMap.clear();
    this.headings = [];
    this.sections = [];
    this.tocEntries = [];
    this.active = [];
  }

  private init(): void {
    this.tocEl = document.getElementById("toc-inner-wrapper");
    if (!this.tocEl) return;

    this.activeIndicator = this.querySelector<HTMLElement>("#active-indicator");
    this.tocEntries = Array.from(this.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
    if (this.tocEntries.length === 0) return;

    this.tocEl.addEventListener("click", this.handleAnchorClick, {
      capture: true,
      signal: this.abortController?.signal,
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

  private toggleActiveHeading(): void {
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

    if (hasActive && this.activeIndicator && this.tocEntries[min] && this.tocEntries[max]) {
      const parentRect = this.getBoundingClientRect();
      const top = this.tocEntries[min].getBoundingClientRect().top - parentRect.top;
      const bottom = this.tocEntries[max].getBoundingClientRect().bottom - parentRect.top;
      this.activeIndicator.style.top = `${top}px`;
      this.activeIndicator.style.height = `${bottom - top}px`;
    }
  }

  private scrollToActiveHeading(): void {
    if (this.anchorNavTarget || !this.tocEl) return;
    const activeNodes = this.querySelectorAll<HTMLElement>(`a.${this.visibleClass}`);
    if (activeNodes.length === 0) return;

    const topmost = activeNodes[0];
    const bottommost = activeNodes[activeNodes.length - 1];
    if (!topmost || !bottommost) return;

    const tocHeight = this.tocEl.clientHeight;
    const top =
      bottommost.getBoundingClientRect().bottom - topmost.getBoundingClientRect().top < 0.9 * tocHeight
        ? topmost.offsetTop - 32
        : bottommost.offsetTop - tocHeight * 0.8;

    this.tocEl.scrollTo({ top, left: 0, behavior: "smooth" });
  }

  private update(): void {
    requestAnimationFrame(() => {
      this.toggleActiveHeading();
      this.scrollToActiveHeading();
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
