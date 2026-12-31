import {
  PagefindDirectWorkerClient,
  derivePagefindPaths,
  resetPagefindEngineForTest,
} from "@islands/pagefind-worker-client";
import { registerSiteSearch } from "@islands/site-search";
import {
  ensureClarityQueue,
  resetClarityLoaderForTest,
  scheduleClarityLoader,
} from "@modules/analytics/clarity-loader";
import { ensureUmamiQueue, resetUmamiLoaderForTest, scheduleUmamiLoader } from "@modules/analytics/umami-loader";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

registerSiteSearch();

beforeEach(() => {
  document.body.innerHTML = "";
  document.head.querySelectorAll('script[data-clarity-tag], script[data-analytics-provider="umami"]').forEach((el) => {
    el.remove();
  });
  document.documentElement.classList.remove("vt-cover-active");
  resetClarityLoaderForTest();
  resetUmamiLoaderForTest();
  resetPagefindEngineForTest();
  delete window.clarity;
  delete (window as unknown as { umami?: unknown }).umami;
  delete window.pagefind;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Clarity 空闲延迟调度与视图过渡避让", () => {
  it("注入前应缓存 window.clarity 调用队列，并在 vt-cover-active 期间避让视图过渡", async () => {
    const clarity = ensureClarityQueue();
    clarity("set", "theme", "dark");
    expect(window.clarity?.q).toHaveLength(1);
    expect(window.clarity?.q?.[0]).toEqual(["set", "theme", "dark"]);

    document.documentElement.classList.add("vt-cover-active");

    scheduleClarityLoader({
      projectId: "demo123456",
      tagUrl: "https://example.invalid/clarity-tag.js",
      postLoadDelayMs: 0,
      idleTimeoutMs: 50,
    });

    // 过渡活跃期内即使经过短空闲时间也绝不能抢跑注入
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    expect(document.head.querySelectorAll("script[data-clarity-tag]")).toHaveLength(0);

    // 过渡结束后自动完成唯一 1 次幂等注入
    document.documentElement.classList.remove("vt-cover-active");
    await vi.waitFor(
      () => {
        expect(document.head.querySelectorAll("script[data-clarity-tag]")).toHaveLength(1);
      },
      { timeout: 2500 },
    );

    const injected = document.head.querySelector<HTMLScriptElement>("script[data-clarity-tag]")!;
    expect(injected.src).toBe("https://example.invalid/clarity-tag.js");
    expect(injected.dataset.astroTransitionPersist).toBe("analytics-clarity-tag");

    // 重复调度保持幂等
    scheduleClarityLoader({
      projectId: "demo123456",
      tagUrl: "https://example.invalid/clarity-tag.js",
      postLoadDelayMs: 0,
      idleTimeoutMs: 50,
    });
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    expect(document.head.querySelectorAll("script[data-clarity-tag]")).toHaveLength(1);
  });

  it("在 postLoadDelayMs 缓冲期内应保持静默避让 LCP，但首次用户交互应立即唤醒注入", async () => {
    scheduleClarityLoader({
      projectId: "demo123456",
      tagUrl: "https://example.invalid/clarity-lcp-guard.js",
      postLoadDelayMs: 600,
      idleTimeoutMs: 50,
    });

    // 缓冲期内无交互时绝不抢跑注入
    await new Promise((resolve) => window.setTimeout(resolve, 150));
    expect(document.head.querySelectorAll("script[data-clarity-tag]")).toHaveLength(0);

    // 模拟用户首次交互，应立即取消等待并完成注入
    window.dispatchEvent(new Event("pointerdown"));
    await vi.waitFor(
      () => {
        expect(document.head.querySelectorAll("script[data-clarity-tag]")).toHaveLength(1);
      },
      { timeout: 1000 },
    );
  });

  it("Umami 应缓冲早期 track 调用，并在空闲期异步幂等注入脚本且零 Partytown 依赖", async () => {
    const queueApi = ensureUmamiQueue();
    queueApi.track("early-event", { from: "test" });

    scheduleUmamiLoader({
      src: "https://example.invalid/umami-script.js",
      websiteId: "11111111-2222-4333-8444-555555555555",
      idleTimeoutMs: 50,
    });

    await vi.waitFor(
      () => {
        expect(document.head.querySelectorAll('script[data-analytics-provider="umami"]')).toHaveLength(1);
      },
      { timeout: 1500 },
    );

    const injected = document.head.querySelector<HTMLScriptElement>('script[data-analytics-provider="umami"]')!;
    expect(injected.src).toBe("https://example.invalid/umami-script.js");
    expect(injected.dataset.websiteId).toBe("11111111-2222-4333-8444-555555555555");
    expect(injected.async).toBe(true);

    const trackSpy = vi.fn();
    (window as unknown as { umami?: { track: typeof trackSpy; identify: () => void } }).umami = {
      track: trackSpy,
      identify: vi.fn(),
    };
    injected.dispatchEvent(new Event("load"));
    expect(trackSpy).toHaveBeenCalledWith("early-event", { from: "test" });
  });
});

describe("Pagefind 直连 Dedicated Web Worker 客户端", () => {
  it("应通过标准 Worker RPC 完成 init/preload/search/getData/releaseData，且零 HEAD 请求", async () => {
    expect(derivePagefindPaths("/pagefind/pagefind.js")).toEqual({
      basePath: "/pagefind/",
      workerUrl: "/pagefind/pagefind-worker.js",
    });

    const fetchSpy = vi.spyOn(window, "fetch");

    const workerScript = `
      const calls = [];
      const released = [];
      self.addEventListener("message", (event) => {
        const { id, method, args } = event.data;
        calls.push(method);
        if (method === "init" || method === "options" || method === "preload" || method === "destroy") {
          self.postMessage({ id, result: true });
          return;
        }
        if (method === "search") {
          self.postMessage({
            id,
            result: {
              results: [
                { id: "doc1", score: 1, data: "data_1" },
                { id: "doc2", score: 0.5, data: "data_2" },
              ],
            },
          });
          return;
        }
        if (method === "getData") {
          const [dataId] = args;
          self.postMessage({
            id,
            result: {
              url: dataId === "data_1" ? "/posts/gazekeep/" : "/posts/other/",
              meta: { title: dataId === "data_1" ? "GazeKeep 使用指南" : "其他文章" },
              excerpt: dataId === "data_1" ? "支持 <mark>GazeKeep</mark> 注视保亮" : "普通摘要",
            },
          });
          return;
        }
        if (method === "releaseData") {
          released.push(args[0]);
          self.postMessage({ id, result: { released: released.slice(), calls: calls.slice() } });
          return;
        }
        self.postMessage({ id, error: "unknown:" + method });
      });
    `;

    const blobUrl = URL.createObjectURL(new Blob([workerScript], { type: "application/javascript" }));
    const client = new PagefindDirectWorkerClient(blobUrl, "/pagefind/");

    try {
      await client.init(20);
      await client.preload("GazeKeep");
      const items = await client.search("GazeKeep", 1);

      expect(items).toEqual([
        {
          url: "/posts/gazekeep/",
          meta: { title: "GazeKeep 使用指南" },
          excerpt: "支持 <mark>GazeKeep</mark> 注视保亮",
        },
      ]);
      // 全程零 fetch/HEAD 探测请求
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      await client.destroy();
      URL.revokeObjectURL(blobUrl);
    }
  });
});
