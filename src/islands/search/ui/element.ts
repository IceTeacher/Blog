import { loadPagefindEngine, type PagefindSearchEngine, type SearchResultItem } from "@islands/search/pagefind/engine";

export type { SearchResultItem };

const DEV_MOCK_RESULTS: SearchResultItem[] = [
  {
    url: "/",
    meta: { title: "本地预览模式" },
    excerpt: "当前为本地开发预览，构建后即可体验完整的站内全文搜索。",
  },
];

const SVG_NS = "http://www.w3.org/2000/svg";
const CHEVRON_RIGHT_PATH =
  "M310.6 233.4c12.5 12.5 12.5 32.8 0 45.3l-192 192c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L242.7 256L73.4 86.6c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l192 192z";

/**
 * 构造搜索结果标题右侧箭头 SVG（优先克隆 Astro 构建期预编译模板，独立测试环境则回退为同规格内联 SVG）
 */
function createSearchArrowIcon(template: HTMLTemplateElement | null): SVGSVGElement {
  const templatedSvg = template?.content.querySelector("svg");
  if (templatedSvg) {
    return templatedSvg.cloneNode(true) as SVGSVGElement;
  }

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 320 512");
  svg.setAttribute("width", "0.63em");
  svg.setAttribute("height", "1em");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "my-auto shrink-0 translate-x-1 text-[0.75rem] text-(--primary) transition");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", CHEVRON_RIGHT_PATH);
  svg.appendChild(path);
  return svg;
}

/**
 * 同步清空按钮显隐态（同时维护 hidden 属性与 Tailwind flex/hidden 类，确保无样式表与生产构建下行为一致）
 */
function syncClearButtonVisibility(input: HTMLInputElement | null, clearBtn: HTMLButtonElement | null): void {
  if (!input || !clearBtn) return;
  const hasValue = input.value.length > 0;
  clearBtn.hidden = !hasValue;
  clearBtn.classList.toggle("hidden", !hasValue);
  clearBtn.classList.toggle("flex", hasValue);
}

/**
 * 站内全文搜索群岛（原生 Web Component，交互时按需直连 Pagefind Web Worker）
 */
export class SiteSearchElement extends HTMLElement {
  private abortController: AbortController | null = null;
  private debounceTimer: number | null = null;
  private activeEngine: PagefindSearchEngine | null = null;
  private latestSeq = 0;

  connectedCallback(): void {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    const desktopInput = this.querySelector<HTMLInputElement>("[data-search-desktop]");
    const mobileInput = this.querySelector<HTMLInputElement>("[data-search-mobile]");
    const desktopClearBtn = this.querySelector<HTMLButtonElement>('[data-search-clear="desktop"]');
    const mobileClearBtn = this.querySelector<HTMLButtonElement>('[data-search-clear="mobile"]');
    const arrowTemplate = this.querySelector<HTMLTemplateElement>("[data-search-arrow-template]");
    const toggleBtn = this.querySelector<HTMLButtonElement>("#search-switch");
    const panel = this.querySelector<HTMLElement>("#search-panel");
    const resultsContainer = this.querySelector<HTMLElement>("[data-search-results]");
    const scriptUrl = this.dataset.pagefindUrl || "/pagefind/pagefind.js";
    const isDev = this.dataset.isDev === "true";

    syncClearButtonVisibility(desktopInput, desktopClearBtn);
    syncClearButtonVisibility(mobileInput, mobileClearBtn);

    const ensureEngine = async (): Promise<PagefindSearchEngine | null> => {
      const engine = await loadPagefindEngine(scriptUrl, { isDev });
      if (engine) {
        this.activeEngine = engine;
      }
      return engine;
    };

    const setDesktopPanelVisible = (show: boolean) => {
      if (!panel) return;
      panel.classList.toggle("float-panel-closed", !show);
    };

    const renderResults = (items: SearchResultItem[]) => {
      if (!resultsContainer) return;
      resultsContainer.replaceChildren();

      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const link = document.createElement("a");
        link.href = item.url;
        link.className =
          "transition first-of-type:mt-2 lg:first-of-type:mt-0 group block rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active)";

        const titleEl = document.createElement("div");
        titleEl.className = "transition text-90 inline-flex items-center font-bold group-hover:text-(--primary)";
        titleEl.textContent = item.meta.title;
        titleEl.appendChild(createSearchArrowIcon(arrowTemplate));

        const excerptEl = document.createElement("div");
        excerptEl.className = "transition text-sm text-50";
        // Pagefind excerpt 仅包含安全的 <mark> 高亮片段
        excerptEl.innerHTML = item.excerpt;

        link.append(titleEl, excerptEl);
        fragment.appendChild(link);
      }

      resultsContainer.appendChild(fragment);
    };

    const renderMessage = (message: string) => {
      if (!resultsContainer) return;
      resultsContainer.replaceChildren();
      const emptyEl = document.createElement("div");
      emptyEl.setAttribute("data-search-empty", "");
      emptyEl.className = "px-3 py-4 text-center text-sm text-50";
      emptyEl.textContent = message;
      resultsContainer.appendChild(emptyEl);
    };

    const executeSearch = async (keyword: string, isDesktop: boolean) => {
      const trimmed = keyword.trim();
      if (!trimmed) {
        renderResults([]);
        if (isDesktop) setDesktopPanelVisible(false);
        return;
      }

      const seq = ++this.latestSeq;
      const engine = await ensureEngine();
      if (seq !== this.latestSeq) return;

      if (engine) {
        const items = await engine.search(trimmed, 10);
        if (seq !== this.latestSeq) return;
        if (items.length > 0) {
          renderResults(items);
        } else {
          renderMessage("未找到相关内容，换个关键词试试吧");
        }
        if (isDesktop) setDesktopPanelVisible(true);
        return;
      }

      if (isDev) {
        renderResults(DEV_MOCK_RESULTS);
        if (isDesktop) setDesktopPanelVisible(true);
        return;
      }

      renderMessage("搜索功能暂时不可用，请稍后再试");
      if (isDesktop) setDesktopPanelVisible(true);
    };

    const scheduleSearch = (keyword: string, isDesktop: boolean) => {
      const trimmed = keyword.trim();
      // Why: 在防抖等待期提前通知 Worker 预热倒排索引分片，降低用户停笔后首帧渲染延迟
      if (trimmed && this.activeEngine?.preload) {
        void this.activeEngine.preload(trimmed);
      }
      if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        void executeSearch(keyword, isDesktop);
      }, 120);
    };

    const clearInput = (input: HTMLInputElement | null, clearBtn: HTMLButtonElement | null, isDesktop: boolean) => {
      if (!input) return;
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      // Why: 递增序列号使在途异步搜索失效，避免清空后旧结果回写并重新弹出结果面板
      this.latestSeq++;
      input.value = "";
      syncClearButtonVisibility(input, clearBtn);
      renderResults([]);
      if (isDesktop) setDesktopPanelVisible(false);
      input.focus();
    };

    desktopInput?.addEventListener(
      "focus",
      () => {
        void ensureEngine();
        if (desktopInput.value.trim()) {
          void executeSearch(desktopInput.value, true);
        }
      },
      { signal },
    );

    desktopInput?.addEventListener(
      "input",
      () => {
        syncClearButtonVisibility(desktopInput, desktopClearBtn);
        scheduleSearch(desktopInput.value, true);
      },
      { signal },
    );

    desktopClearBtn?.addEventListener("click", () => clearInput(desktopInput, desktopClearBtn, true), { signal });

    mobileInput?.addEventListener(
      "focus",
      () => {
        void ensureEngine();
        if (mobileInput.value.trim()) {
          void executeSearch(mobileInput.value, false);
        }
      },
      { signal },
    );

    mobileInput?.addEventListener(
      "input",
      () => {
        syncClearButtonVisibility(mobileInput, mobileClearBtn);
        scheduleSearch(mobileInput.value, false);
      },
      { signal },
    );

    mobileClearBtn?.addEventListener("click", () => clearInput(mobileInput, mobileClearBtn, false), { signal });

    toggleBtn?.addEventListener(
      "click",
      () => {
        panel?.classList.toggle("float-panel-closed");
        void ensureEngine();
        if (panel && !panel.classList.contains("float-panel-closed")) {
          mobileInput?.focus();
          if (mobileInput?.value.trim()) {
            void executeSearch(mobileInput.value, false);
          }
        }
      },
      { signal },
    );

    const invalidatePendingSearch = () => {
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.latestSeq++;
    };

    document.addEventListener("astro:before-swap", invalidatePendingSearch, { signal });
    document.addEventListener(
      "click",
      (event) => {
        const target = event.target;
        if (target instanceof Node && !this.contains(target)) {
          invalidatePendingSearch();
        }
      },
      { signal },
    );

    // Why: <site-search> 按需懒加载升级前，仅当用户仍处于活跃搜索上下文（桌面输入框保持聚焦，
    // 或移动端搜索面板仍为打开态）时才补跑检索与预热，防止已点击空白处关闭或切页后旧结果重新弹出面板。
    const isDesktopActive = Boolean(desktopInput && document.activeElement === desktopInput);
    const isMobilePanelOpen = Boolean(panel && !panel.classList.contains("float-panel-closed"));
    if (isDesktopActive && desktopInput?.value.trim()) {
      void executeSearch(desktopInput.value, true);
    } else if (isMobilePanelOpen && mobileInput?.value.trim()) {
      void executeSearch(mobileInput.value, false);
    } else if (isDesktopActive || (mobileInput && document.activeElement === mobileInput)) {
      void ensureEngine();
    }
  }

  disconnectedCallback(): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
  }
}

export function registerSiteSearch(): void {
  if (typeof customElements !== "undefined" && !customElements.get("site-search")) {
    customElements.define("site-search", SiteSearchElement);
  }
}

registerSiteSearch();
