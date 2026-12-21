export interface SearchResultItem {
  url: string;
  meta: {
    title: string;
  };
  excerpt: string;
}

interface PagefindModule {
  options?: (opts: { excerptLength?: number }) => Promise<void>;
  search: (query: string) => Promise<{
    results: Array<{ data: () => Promise<SearchResultItem> }>;
  }>;
}

const DEV_MOCK_RESULTS: SearchResultItem[] = [
  {
    url: "/",
    meta: { title: "本地预览模式" },
    excerpt: "当前为本地开发预览，构建后即可体验完整的站内全文搜索。",
  },
];

let pagefindPromise: Promise<PagefindModule | null> | null = null;

/**
 * 按需加载 Pagefind 搜索引擎（首屏 0 字节，首次交互时才动态导入）
 */
async function loadPagefind(scriptUrl: string): Promise<PagefindModule | null> {
  if (typeof window !== "undefined" && window.pagefind) {
    return window.pagefind as unknown as PagefindModule;
  }

  if (pagefindPromise) return pagefindPromise;

  pagefindPromise = (async () => {
    try {
      const response = await fetch(scriptUrl, { method: "HEAD" });
      if (!response.ok) {
        pagefindPromise = null;
        return null;
      }
      // Why: 使用运行时字符串动态 import，防止 Vite 打包阶段将运行期产物 `/pagefind/pagefind.js` 解析为静态模块
      const mod = (await import(/* @vite-ignore */ scriptUrl)) as PagefindModule;
      await mod.options?.({ excerptLength: 20 });
      window.pagefind = mod as unknown as Window["pagefind"];
      return mod;
    } catch {
      pagefindPromise = null;
      return null;
    }
  })();

  return pagefindPromise;
}

/**
 * 站内全文搜索群岛（原生 Web Component，交互时按需加载 Pagefind）
 */
export class SiteSearchElement extends HTMLElement {
  private abortController: AbortController | null = null;
  private debounceTimer: number | null = null;
  private latestSeq = 0;

  connectedCallback(): void {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    const desktopInput = this.querySelector<HTMLInputElement>("[data-search-desktop]");
    const mobileInput = this.querySelector<HTMLInputElement>("[data-search-mobile]");
    const toggleBtn = this.querySelector<HTMLButtonElement>("#search-switch");
    const panel = this.querySelector<HTMLElement>("#search-panel");
    const resultsContainer = this.querySelector<HTMLElement>("[data-search-results]");
    const scriptUrl = this.dataset.pagefindUrl || "/pagefind/pagefind.js";
    const isDev = this.dataset.isDev === "true";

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

        const arrow = document.createElement("span");
        arrow.className = "transition text-xs translate-x-1 ml-1 text-(--primary)";
        arrow.textContent = "›";
        titleEl.appendChild(arrow);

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
      let items: SearchResultItem[] = [];

      const pagefind = await loadPagefind(scriptUrl);
      if (seq !== this.latestSeq) return;

      if (pagefind) {
        const response = await pagefind.search(trimmed);
        items = await Promise.all(response.results.slice(0, 10).map((r) => r.data()));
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
      if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        void executeSearch(keyword, isDesktop);
      }, 120);
    };

    desktopInput?.addEventListener(
      "focus",
      () => {
        void loadPagefind(scriptUrl);
        if (desktopInput.value.trim()) {
          void executeSearch(desktopInput.value, true);
        }
      },
      { signal },
    );

    desktopInput?.addEventListener("input", () => scheduleSearch(desktopInput.value, true), {
      signal,
    });

    mobileInput?.addEventListener(
      "focus",
      () => {
        void loadPagefind(scriptUrl);
      },
      { signal },
    );

    mobileInput?.addEventListener("input", () => scheduleSearch(mobileInput.value, false), {
      signal,
    });

    toggleBtn?.addEventListener(
      "click",
      () => {
        panel?.classList.toggle("float-panel-closed");
        void loadPagefind(scriptUrl);
        if (panel && !panel.classList.contains("float-panel-closed")) {
          mobileInput?.focus();
        }
      },
      { signal },
    );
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
