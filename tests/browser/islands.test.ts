import { registerArchiveFilter } from "@islands/archive/filter";
import { registerGithubRepoCard } from "@modules/markdown-nodes/github-card/runtime/element";
import { registerHuePicker } from "@islands/theme/hue/picker";
import { syncImagesInRoot } from "@islands/media/loading/loader";
import { initLazyControls } from "@islands/runtime/interaction/delegation";
import { registerSiteSearch } from "@islands/search/ui/element";
import { registerThemeToggle } from "@islands/theme/mode/toggle";
import { handleWidgetCollapseClick } from "@islands/sidebar/widget/collapse";
import {
  captureTwikooStyles,
  ensureTwikooStyles,
  loadTwikooScript,
  resetTwikooLoaderForTest,
} from "@modules/comments/twikoo/runtime/loader";
import { registerTwikooComments, type TwikooCommentsElement } from "@modules/comments/twikoo/runtime/element";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

registerThemeToggle();
registerHuePicker();
registerArchiveFilter();

registerTwikooComments();
registerGithubRepoCard();
registerSiteSearch();

beforeEach(() => {
  document.body.innerHTML = "";
  document.head.querySelectorAll("style[data-twikoo], script[data-twikoo-src]").forEach((el) => {
    el.remove();
  });
  document.documentElement.classList.remove("dark");
  document.documentElement.style.removeProperty("--hue");
  localStorage.clear();
  sessionStorage.clear();
  resetTwikooLoaderForTest();
  delete window.twikoo;
  delete window.pagefind;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("真实 Chromium 浏览器下的交互群岛测试", () => {
  it("<theme-toggle> 应能切换亮/暗模式并持久化至 localStorage", () => {
    document.body.innerHTML = `
      <theme-toggle>
        <button id="scheme-switch" type="button">
          <span data-theme-icon="light"></span>
          <span data-theme-icon="dark"></span>
          <span data-theme-icon="auto"></span>
        </button>
        <div id="light-dark-panel" class="float-panel-closed">
          <button type="button" data-theme-option="light">亮色</button>
          <button type="button" data-theme-option="dark">暗色</button>
          <button type="button" data-theme-option="auto">系统</button>
        </div>
      </theme-toggle>
    `;

    const darkBtn = document.querySelector<HTMLButtonElement>('[data-theme-option="dark"]');
    darkBtn?.click();

    expect(localStorage.getItem("theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(darkBtn?.classList.contains("current-theme-btn")).toBe(true);

    const lightBtn = document.querySelector<HTMLButtonElement>('[data-theme-option="light"]');
    lightBtn?.click();
    expect(localStorage.getItem("theme")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("<hue-picker> 应实时更新根元素 --hue 并支持一键重置", () => {
    document.body.innerHTML = `
      <hue-picker id="display-setting" data-default-hue="250">
        <button type="button" data-reset-hue class="opacity-0 pointer-events-none">Reset</button>
        <span id="hueValue">250</span>
        <input id="colorSlider" type="range" min="0" max="360" step="5" value="250" />
      </hue-picker>
    `;

    const slider = document.querySelector<HTMLInputElement>("#colorSlider")!;
    const hueValue = document.querySelector<HTMLElement>("#hueValue")!;
    const resetBtn = document.querySelector<HTMLButtonElement>("[data-reset-hue]")!;

    slider.value = "180";
    slider.dispatchEvent(new Event("input", { bubbles: true }));

    expect(document.documentElement.style.getPropertyValue("--hue")).toBe("180");
    expect(hueValue.textContent).toBe("180");
    expect(resetBtn.classList.contains("opacity-0")).toBe(false);

    resetBtn.click();
    expect(document.documentElement.style.getPropertyValue("--hue")).toBe("250");
    expect(resetBtn.classList.contains("opacity-0")).toBe(true);
  });

  it("<archive-filter> 应根据查询参数筛选预渲染时间轴并隐藏空年份", () => {
    document.body.innerHTML = `
      <archive-filter data-post-count-label="篇文章" data-posts-count-label="篇文章">
        <section data-archive-year="2026">
          <div data-year-count>1 篇文章</div>
          <a data-archive-post data-tags="技术\u001f前端" data-category="代码人生">A</a>
        </section>
        <section data-archive-year="2025">
          <div data-year-count>1 篇文章</div>
          <a data-archive-post data-tags="随笔" data-category="随笔">B</a>
        </section>
      </archive-filter>
    `;

    const filterEl = document.querySelector<HTMLElement & { applyFilterFromLocation: (s: string) => void }>(
      "archive-filter",
    )!;
    filterEl.applyFilterFromLocation("?tag=%E9%9A%8F%E7%AC%94");

    const year2026 = document.querySelector<HTMLElement>('[data-archive-year="2026"]')!;
    const year2025 = document.querySelector<HTMLElement>('[data-archive-year="2025"]')!;
    expect(year2026.classList.contains("hidden")).toBe(true);
    expect(year2025.classList.contains("hidden")).toBe(false);
    expect(year2025.querySelector("[data-year-count]")?.textContent).toBe("1 篇文章");
  });

  it("<widget-collapse> 点击更多按钮后应展开列表并隐藏按钮（含生产委托路径）", () => {
    document.body.innerHTML = `
      <widget-collapse data-id="cats" data-is-collapsed="true">
        <div id="cats" class="collapsed">Items</div>
        <div class="expand-btn"><button type="button">更多</button></div>
      </widget-collapse>
    `;

    const btn = document.querySelector<HTMLElement>(".expand-btn")!;
    initLazyControls(() => {});
    btn.click();

    expect(document.querySelector("#cats")?.classList.contains("collapsed")).toBe(false);
    expect(btn.classList.contains("hidden")).toBe(true);

    // 验证生产环境事件委托 helper 独立驱动同样生效
    document.body.innerHTML = `
      <widget-collapse data-id="tags" data-is-collapsed="true">
        <div id="tags" class="collapsed">Tags</div>
        <div class="expand-btn"><button type="button">更多</button></div>
      </widget-collapse>
    `;
    const delegateBtn = document.querySelector<HTMLElement>(".expand-btn button")!;
    expect(handleWidgetCollapseClick(delegateBtn)).toBe(true);
    expect(document.querySelector("#tags")?.classList.contains("collapsed")).toBe(false);
    expect(document.querySelector(".expand-btn")?.classList.contains("hidden")).toBe(true);
  });

  it("<twikoo-comments> 应以独立契约调用 window.twikoo.init 并正确切换就绪态", async () => {
    const initSpy = vi.fn().mockResolvedValue(undefined);
    window.twikoo = { init: initSpy };

    document.body.innerHTML = `
      <twikoo-comments
        data-env-id="https://twikoo.rainafter.cn"
        data-path="/posts/test-slug"
        data-script-url="https://example.invalid/twikoo.min.js"
        data-lang="zh-CN"
        data-state="idle"
      >
        <div data-twikoo-status>Loading</div>
        <div data-twikoo-error class="hidden"><button data-twikoo-retry>Retry</button></div>
        <div id="tcomment" data-twikoo-mount></div>
      </twikoo-comments>
    `;

    const el = document.querySelector<TwikooCommentsElement>("twikoo-comments")!;
    await el.mountComments();

    expect(initSpy).toHaveBeenCalledTimes(1);
    expect(initSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        envId: "https://twikoo.rainafter.cn",
        path: "/posts/test-slug",
        lang: "zh-CN",
      }),
    );
    expect(el.dataset.state).toBe("ready");
    expect(el.querySelector("[data-twikoo-status]")?.classList.contains("hidden")).toBe(true);
  });

  it("ClientRouter 切页清除 style[data-twikoo] 后，再次挂载 <twikoo-comments> 应自动恢复基础样式且不重复注入", async () => {
    const initSpy = vi.fn().mockResolvedValue(undefined);
    window.twikoo = { init: initSpy };

    // 模拟 Twikoo 首次执行时注入的 <style data-twikoo="">
    const injectedStyle = document.createElement("style");
    injectedStyle.setAttribute("data-twikoo", "");
    injectedStyle.textContent = ".twikoo .tk-icon svg { height: 1em; }";
    document.head.appendChild(injectedStyle);

    expect(captureTwikooStyles()).toBe(1);

    // 模拟 ClientRouter swapHeadElements 切去无评论页面时移除了 <style data-twikoo="">
    injectedStyle.remove();
    expect(document.head.querySelectorAll("style[data-twikoo]").length).toBe(0);

    // 切回含评论页面重新挂载 <twikoo-comments>
    document.body.innerHTML = `
      <twikoo-comments
        data-env-id="https://twikoo.rainafter.cn"
        data-path="/posts/second-visit"
        data-script-url="https://example.invalid/twikoo.min.js"
        data-lang="zh-CN"
        data-state="idle"
      >
        <div data-twikoo-status>Loading</div>
        <div data-twikoo-error class="hidden"><button data-twikoo-retry>Retry</button></div>
        <div id="tcomment" data-twikoo-mount></div>
      </twikoo-comments>
    `;

    const el = document.querySelector<TwikooCommentsElement>("twikoo-comments")!;
    await el.mountComments();

    const restoredStyles = document.head.querySelectorAll("style[data-twikoo]");
    expect(restoredStyles.length).toBe(1);
    expect(restoredStyles[0]?.textContent).toContain(".twikoo .tk-icon svg { height: 1em; }");

    // 幂等校验：再次调用 ensureTwikooStyles 不应重复追加节点
    expect(ensureTwikooStyles()).toBe(true);
    expect(document.head.querySelectorAll("style[data-twikoo]").length).toBe(1);
  });

  it("脚本加载未完成前若被 swapHeadElements 移除，再次调用 loadTwikooScript 应能重建脚本而非永久挂起", async () => {
    // Why: 使用 RFC 2606 保留无效域名避免向真实外网发请求，并显式捕获被丢弃旧请求的拒绝态，
    // 防止已脱离 DOM 的旧 <script> 延迟触发 error 事件造成 Vitest Unhandled Rejection。
    const url = "https://example.invalid/twikoo-race-test.js";
    const firstPromise = loadTwikooScript(url);
    const firstRejection = firstPromise.then(
      () => null,
      (error: unknown) => error,
    );
    const firstScript = document.head.querySelector<HTMLScriptElement>(`script[data-twikoo-src="${CSS.escape(url)}"]`);
    expect(firstScript).not.toBeNull();

    // 模拟切页移除尚未加载完成的 <script>
    firstScript?.remove();

    const secondPromise = loadTwikooScript(url);
    expect(secondPromise).not.toBe(firstPromise);

    const recreatedScript = document.head.querySelector<HTMLScriptElement>(
      `script[data-twikoo-src="${CSS.escape(url)}"]`,
    );
    expect(recreatedScript).not.toBeNull();

    // 模拟被移除的旧脚本延迟加载失败：既应安全落定旧 Promise，也不得误删新建请求的缓存条目
    firstScript?.dispatchEvent(new Event("error"));
    expect(await firstRejection).toBeInstanceOf(Error);
    expect(loadTwikooScript(url)).toBe(secondPromise);

    const initSpy = vi.fn();
    window.twikoo = { init: initSpy };
    const styleEl = document.createElement("style");
    styleEl.setAttribute("data-twikoo", "");
    styleEl.textContent = ".twikoo { display: block; }";
    document.head.appendChild(styleEl);

    recreatedScript?.dispatchEvent(new Event("load"));
    const api = await secondPromise;
    expect(api.init).toBe(initSpy);
  });

  it("<github-repo-card> 拉取失败应退出 fetch-waiting 并呈现友好中文降级文案，空字段亦使用中文回退", async () => {
    vi.spyOn(window, "fetch").mockResolvedValueOnce(new Response(null, { status: 500 }));

    document.body.innerHTML = `
      <github-repo-card data-repo="IceTeacher/FailDemo">
        <a class="card-github fetch-waiting" data-gc-card href="https://github.com/IceTeacher/FailDemo">
          <div data-gc-description>正在获取项目信息…</div>
          <div data-gc-stars>--</div>
          <div data-gc-forks>--</div>
          <div data-gc-license>--</div>
        </a>
      </github-repo-card>
    `;

    await vi.waitFor(() => {
      const card = document.querySelector<HTMLElement>("[data-gc-card]")!;
      expect(card.classList.contains("fetch-error")).toBe(true);
    });

    const failedCard = document.querySelector<HTMLElement>("[data-gc-card]")!;
    expect(failedCard.classList.contains("fetch-waiting")).toBe(false);
    expect(document.querySelector("[data-gc-description]")?.textContent).toBe(
      "暂时无法获取项目信息，点击前往 GitHub 查看",
    );

    // 正常响应但 description / license 均为空时使用中文回退
    vi.spyOn(window, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          description: null,
          license: null,
          stargazers_count: 12,
          forks: 3,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    document.body.innerHTML = `
      <github-repo-card data-repo="IceTeacher/EmptyMeta">
        <a class="card-github fetch-waiting" data-gc-card href="https://github.com/IceTeacher/EmptyMeta">
          <div data-gc-description>正在获取项目信息…</div>
          <div data-gc-stars>--</div>
          <div data-gc-forks>--</div>
          <div data-gc-license>--</div>
        </a>
      </github-repo-card>
    `;

    await vi.waitFor(() => {
      const card = document.querySelector<HTMLElement>("[data-gc-card]")!;
      expect(card.classList.contains("fetch-waiting")).toBe(false);
    });

    expect(document.querySelector("[data-gc-description]")?.textContent).toBe("暂无项目简介");
    expect(document.querySelector("[data-gc-license]")?.textContent).toBe("未声明协议");
  });

  it("<site-search> 无匹配结果时应展示友好中文空状态，清空输入后自动收起", async () => {
    window.pagefind = {
      search: vi.fn().mockResolvedValue({ results: [] }),
    } as unknown as Window["pagefind"];

    document.body.innerHTML = `
      <site-search data-pagefind-url="/pagefind/pagefind.js" data-is-dev="false">
        <input type="search" data-search-desktop />
        <div id="search-panel" class="float-panel-closed">
          <div data-search-results></div>
        </div>
      </site-search>
    `;

    const input = document.querySelector<HTMLInputElement>("[data-search-desktop]")!;
    const panel = document.querySelector<HTMLElement>("#search-panel")!;

    input.value = "完全不存在的关键词xyz";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    await vi.waitFor(() => {
      expect(document.querySelector("[data-search-empty]")?.textContent).toContain("未找到相关内容");
    });
    expect(panel.classList.contains("float-panel-closed")).toBe(false);

    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => {
      expect(panel.classList.contains("float-panel-closed")).toBe(true);
    });
  });

  it("<site-search> 应联动自定义清空按钮显隐，并在搜索结果标题中渲染矢量 chevron-right SVG 箭头", async () => {
    window.pagefind = {
      search: vi.fn().mockResolvedValue({
        results: [
          {
            data: async () => ({
              url: "/posts/demo/",
              meta: { title: "心兰相随，回风入圃" },
              excerpt: "第一次来到<mark>兰</mark>圃便喜欢上了这里。",
            }),
          },
        ],
      }),
    } as unknown as Window["pagefind"];

    document.body.innerHTML = `
      <site-search data-pagefind-url="/pagefind/pagefind.js" data-is-dev="false">
        <input type="search" data-search-desktop />
        <button type="button" data-search-clear="desktop" hidden class="hidden">清空</button>
        <div id="search-panel" class="float-panel-closed">
          <div data-search-results></div>
        </div>
      </site-search>
    `;

    const input = document.querySelector<HTMLInputElement>("[data-search-desktop]")!;
    const clearBtn = document.querySelector<HTMLButtonElement>('[data-search-clear="desktop"]')!;
    const panel = document.querySelector<HTMLElement>("#search-panel")!;

    expect(clearBtn.hidden).toBe(true);

    input.value = "兰";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(clearBtn.hidden).toBe(false);
    expect(clearBtn.classList.contains("flex")).toBe(true);

    await vi.waitFor(() => {
      const link = document.querySelector<HTMLAnchorElement>('[data-search-results] a[href="/posts/demo/"]');
      expect(link).not.toBeNull();
    });

    const titleEl = document.querySelector<HTMLElement>("[data-search-results] a > div")!;
    const arrowSvg = titleEl.querySelector<SVGSVGElement>("svg");
    expect(arrowSvg).not.toBeNull();
    expect(arrowSvg?.getAttribute("viewBox")).toBe("0 0 320 512");
    expect(arrowSvg?.getAttribute("height")).toBe("1em");
    expect(titleEl.textContent).not.toContain("›");

    // 点击清空按钮后应清空输入、隐藏按钮、清空结果并收起桌面面板
    clearBtn.click();
    expect(input.value).toBe("");
    expect(clearBtn.hidden).toBe(true);
    expect(clearBtn.classList.contains("hidden")).toBe(true);
    expect(document.querySelectorAll("[data-search-results] a").length).toBe(0);
    expect(panel.classList.contains("float-panel-closed")).toBe(true);
  });

  it("<site-search> 移动端在防抖期被外部点击关闭后重新打开应补跑已有关键词检索", async () => {
    const searchSpy = vi.fn().mockResolvedValue({
      results: [
        {
          data: async () => ({
            url: "/posts/mobile-reopen/",
            meta: { title: "移动端重开测试" },
            excerpt: "命中<mark>new</mark>关键词",
          }),
        },
      ],
    });
    window.pagefind = { search: searchSpy } as unknown as Window["pagefind"];

    document.body.innerHTML = `
      <div id="outside-area">Outside</div>
      <site-search data-pagefind-url="/pagefind/pagefind.js" data-is-dev="false">
        <button type="button" id="search-switch">打开搜索</button>
        <div id="search-panel" class="float-panel-closed">
          <input type="search" data-search-mobile />
          <div data-search-results></div>
        </div>
      </site-search>
    `;

    const toggleBtn = document.querySelector<HTMLButtonElement>("#search-switch")!;
    const mobileInput = document.querySelector<HTMLInputElement>("[data-search-mobile]")!;
    const panel = document.querySelector<HTMLElement>("#search-panel")!;
    const outside = document.querySelector<HTMLElement>("#outside-area")!;

    toggleBtn.click();
    mobileInput.value = "new";
    mobileInput.dispatchEvent(new Event("input", { bubbles: true }));

    // 120ms 防抖期内点击外部取消搜索并关闭面板
    outside.click();
    panel.classList.add("float-panel-closed");
    await new Promise((resolve) => window.setTimeout(resolve, 160));
    expect(searchSpy).not.toHaveBeenCalled();

    // 重新打开移动端搜索面板，应立即对输入框中保留的关键词补跑检索
    toggleBtn.click();
    await vi.waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith("new");
      expect(document.querySelector('[data-search-results] a[href="/posts/mobile-reopen/"]')).not.toBeNull();
    });
  });

  it("syncImagesInRoot 应精确驱动容器与裸图的 loading -> loaded/error 状态切换", () => {
    document.body.innerHTML = `
      <div id="wrap-ok" data-img-shimmer="loading"><img alt="ok" /></div>
      <div id="wrap-err" data-img-shimmer="loading"><img alt="err" /></div>
      <img id="bare-ok" data-img-state="loading" alt="bare-ok" />
      <img id="bare-err" data-img-state="loading" alt="bare-err" />
    `;

    const wrapOk = document.querySelector<HTMLElement>("#wrap-ok")!;
    const wrapErr = document.querySelector<HTMLElement>("#wrap-err")!;
    const bareOk = document.querySelector<HTMLImageElement>("#bare-ok")!;
    const bareErr = document.querySelector<HTMLImageElement>("#bare-err")!;

    // 模拟尚未加载完成的远程图片（complete === false）
    for (const img of [wrapOk.querySelector("img")!, wrapErr.querySelector("img")!, bareOk, bareErr]) {
      Object.defineProperty(img, "complete", { value: false, configurable: true });
    }

    syncImagesInRoot(document);
    expect(wrapOk.dataset.imgShimmer).toBe("loading");
    expect(bareOk.dataset.imgState).toBe("loading");

    wrapOk.querySelector("img")!.dispatchEvent(new Event("load"));
    wrapErr.querySelector("img")!.dispatchEvent(new Event("error"));
    bareOk.dispatchEvent(new Event("load"));
    bareErr.dispatchEvent(new Event("error"));

    expect(wrapOk.dataset.imgShimmer).toBe("loaded");
    expect(wrapOk.dataset.imgReveal).toBe("true");
    expect(wrapErr.dataset.imgShimmer).toBe("error");
    expect(wrapErr.dataset.imgReveal).toBeUndefined();
    expect(bareOk.dataset.imgState).toBe("loaded");
    expect(bareOk.dataset.imgReveal).toBe("true");
    expect(bareErr.dataset.imgState).toBe("error");
  });
});
