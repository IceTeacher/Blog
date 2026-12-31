import { buildClarityTagUrl } from "@modules/analytics/config";
import { expect, test } from "../helpers/e2e-fixture";
import { defaultProdAnalytics, getPublishedPosts, siteConfig } from "../helpers/site-data";

interface CapturedUmamiEvent {
  type?: string;
  payload?: {
    title?: string;
    url?: string;
    name?: string;
    ttfb?: number;
    fcp?: number;
    lcp?: number;
    cls?: number;
    inp?: number;
    duration?: number;
  };
}

function buildUmamiProbeScript(endpoint: string): string {
  return `
(() => {
  const scriptEl = document.currentScript;
  const websiteId = scriptEl?.getAttribute("data-website-id") || "";
  const endpoint = ${JSON.stringify(endpoint)};
  const send = (type, payload) => {
    fetch(endpoint, {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        "x-umami-website-id": websiteId,
      },
      body: JSON.stringify({ type, payload }),
    }).catch(() => {});
  };
  const sendPageview = () => {
    send("event", {
      website: websiteId,
      url: location.href,
      title: document.title,
    });
  };
  const wrapHistory = (method) => {
    const orig = history[method];
    history[method] = function (...args) {
      const ret = orig.apply(this, args);
      setTimeout(sendPageview, 30);
      return ret;
    };
  };
  wrapHistory("pushState");
  wrapHistory("replaceState");
  window.umami = {
    track: (name, data) => {
      send("event", {
        website: websiteId,
        url: location.href,
        title: document.title,
        name: typeof name === "string" ? name : "custom",
        data,
      });
    },
    identify: () => {},
  };
  sendPageview();
})();
`;
}

function pickSearchQueryFromPublishedPosts(): string {
  const firstTitle = getPublishedPosts()[0]?.title ?? "";
  const asciiToken = firstTitle.match(/[A-Za-z][A-Za-z0-9_-]{3,}/)?.[0];
  if (asciiToken) return asciiToken;
  const cjkChars = firstTitle.replace(/[^\u4e00-\u9fff]/g, "");
  return cjkChars.slice(0, 2) || firstTitle.slice(0, 2);
}

test.describe("双站点统计轻量化空闲激活与站内搜索 Worker 自证测试", () => {
  test("Umami 空闲异步注入（零 Partytown 代理开销）、Clarity 空闲激活且搜索零主线程引擎加载", async ({
    context,
    page,
  }) => {
    const umamiEvents: CapturedUmamiEvent[] = [];
    const umamiScriptRequests: string[] = [];
    const proxytownRequests: string[] = [];
    const clarityRequests: string[] = [];
    const pagefindMainRequests: string[] = [];
    const pagefindWorkerRequests: string[] = [];
    const pagefindWasmRequests: string[] = [];
    const headRequests: string[] = [];
    const consoleWarnings: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "warning" && msg.text().includes("Deprecated API for given entry type")) {
        consoleWarnings.push(msg.text());
      }
    });

    const umamiCfg = defaultProdAnalytics.umami;
    const clarityCfg = defaultProdAnalytics.clarity;
    // Why: 本地与 CI 均通过 `scripts/run-e2e.ts` 注入同一套确定性虚构统计变量，
    // 强制全链路执行统计断言，彻底杜绝本地静默跳过造成“本地绿、CI 红”。
    expect(
      umamiCfg,
      "E2E 必须注入 PUBLIC_UMAMI_SCRIPT_URL 与 PUBLIC_UMAMI_WEBSITE_ID（请用 build:e2e / test:e2e）",
    ).not.toBeNull();
    expect(clarityCfg, "E2E 必须注入 PUBLIC_CLARITY_ID（请用 build:e2e / test:e2e）").not.toBeNull();
    const resolvedUmami = umamiCfg!;
    const resolvedClarity = clarityCfg!;
    const umamiOrigin = new URL(resolvedUmami.src).origin;
    const clarityOrigin = new URL(resolvedClarity.tagBaseUrl).origin;

    const umamiProbeScript = buildUmamiProbeScript(resolvedUmami.apiEndpoint);
    await context.route(`${umamiOrigin}/**`, async (route) => {
      const req = route.request();
      const corsHeaders = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "*",
      };

      if (req.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: corsHeaders });
        return;
      }

      if (req.url() === resolvedUmami.src || req.url().includes("/script.js")) {
        umamiScriptRequests.push(req.url());
        await route.fulfill({
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/javascript; charset=utf-8",
          },
          body: umamiProbeScript,
        });
        return;
      }

      if (req.url() === resolvedUmami.apiEndpoint || req.url().includes("/api/send")) {
        try {
          const parsed = req.postDataJSON() as CapturedUmamiEvent;
          umamiEvents.push(parsed);
        } catch {
          // 忽略非 JSON 载荷
        }
        await route.fulfill({
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ cache: "e2e-cache" }),
        });
        return;
      }

      await route.fulfill({ status: 204, headers: corsHeaders });
    });

    await context.route(`${clarityOrigin}/**`, async (route) => {
      clarityRequests.push(route.request().url());
      await route.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "application/javascript; charset=utf-8",
        },
        body: "window.clarity && (window.clarity.v = 'e2e-mock');",
      });
    });

    context.on("request", (req) => {
      const reqUrl = req.url();
      if (reqUrl.includes("/~partytown/proxytown")) {
        proxytownRequests.push(reqUrl);
      }
      if (reqUrl.includes("/pagefind/pagefind.js")) {
        pagefindMainRequests.push(reqUrl);
      }
      if (reqUrl.includes("/pagefind/pagefind-worker.js")) {
        pagefindWorkerRequests.push(reqUrl);
      }
      if (reqUrl.includes("/pagefind/wasm.")) {
        pagefindWasmRequests.push(reqUrl);
      }
      if (req.method() === "HEAD" && reqUrl.includes("/pagefind/")) {
        headRequests.push(reqUrl);
      }
    });

    await context.addInitScript(() => {
      window.rainafterEnableLocalAnalytics = true;
    });

    await page.goto("/");

    // 1. 实证 Umami 空闲异步注入并送达首页 PV，且零 Partytown 代理与沙箱 iframe
    await expect(page.locator('script[data-analytics-provider="umami"]')).toHaveCount(1, { timeout: 8000 });
    await expect
      .poll(
        () => umamiEvents.some((ev) => ev.type === "event" && !ev.payload?.name && ev.payload?.url?.endsWith("/")),
        { timeout: 8000 },
      )
      .toBe(true);

    // 验证主线程 window.umami.track 成功上报自定义事件
    await page.evaluate(() => {
      window.umami?.track("custom-ping");
    });
    await expect
      .poll(() => umamiEvents.some((ev) => ev.type === "event" && ev.payload?.name === "custom-ping"), {
        timeout: 8000,
      })
      .toBe(true);

    // 等待浏览器记录首页 LCP/FCP，确保后续切页结算的性能包包含真实指标
    await page.waitForTimeout(300);

    // 2. 实证 Clarity 在空闲期于主线程精确激活 1 次（非 Partytown Worker）
    await expect.poll(() => clarityRequests.length, { timeout: 8000 }).toBe(1);
    expect(clarityRequests[0]).toContain(buildClarityTagUrl(resolvedClarity.projectId, resolvedClarity.tagBaseUrl));

    // 3. 实证原地壳层换页（/ -> /about/）时脚本存活、旧页性能信标标题不串页
    const viewportWidth = page.viewportSize()?.width ?? 1440;
    if (viewportWidth >= 768) {
      await page.locator('nav[aria-label="主导航"] a[aria-label="关于"]').click();
    } else {
      await page.locator("#nav-menu-switch").click();
      await page.locator('#nav-menu-panel a[href="/about/"]').click();
    }
    await expect(page).toHaveURL(/\/about\/$/);

    await expect
      .poll(
        () =>
          umamiEvents.some(
            (ev) =>
              ev.type === "performance" &&
              ev.payload?.url?.endsWith("/") &&
              ev.payload?.title?.includes(siteConfig.title),
          ),
        { timeout: 8000 },
      )
      .toBe(true);

    const homePerfEvent = umamiEvents.find((ev) => ev.type === "performance" && ev.payload?.url?.endsWith("/"));
    expect(homePerfEvent?.payload?.title).not.toContain("关于");
    expect(typeof homePerfEvent?.payload?.ttfb).toBe("number");
    expect(typeof homePerfEvent?.payload?.fcp).toBe("number");
    expect(typeof homePerfEvent?.payload?.lcp).toBe("number");

    await expect
      .poll(() => umamiEvents.some((ev) => ev.type === "event" && ev.payload?.url?.endsWith("/about/")), {
        timeout: 8000,
      })
      .toBe(true);

    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(0);
    expect(
      await page.evaluate(() => document.head.querySelectorAll('script[data-analytics-provider="umami"]').length),
    ).toBe(1);
    expect(await page.evaluate(() => document.head.querySelectorAll("script[data-clarity-tag]").length)).toBe(1);

    // 4. 实证跨壳层换页（/about/ -> /404/ -> /）后脚本唯一存在、零重复下载执行且无 Partytown 残留
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "/404/";
      link.id = "e2e-to-404";
      link.textContent = "to-404";
      link.style.cssText = "position:fixed;top:8px;left:8px;z-index:99999;padding:8px 12px;background:#fff;color:#000;";
      document.body.appendChild(link);
    });
    await page.locator("#e2e-to-404").click();
    await expect(page.locator("h1")).toHaveText("404");
    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(0);
    expect(
      await page.evaluate(() => document.head.querySelectorAll('script[data-analytics-provider="umami"]').length),
    ).toBe(1);
    expect(await page.evaluate(() => document.head.querySelectorAll("script[data-clarity-tag]").length)).toBe(1);

    await page.locator('a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(0);
    expect(
      await page.evaluate(() => document.head.querySelectorAll('script[data-analytics-provider="umami"]').length),
    ).toBe(1);
    expect(umamiScriptRequests).toHaveLength(1);
    expect(await page.evaluate(() => document.head.querySelectorAll("script[data-clarity-tag]").length)).toBe(1);
    expect(clarityRequests).toHaveLength(1);

    // 5. 实证无废弃 API 警告且彻底零 Partytown proxytown 同步代理请求
    expect(consoleWarnings).toEqual([]);
    expect(proxytownRequests).toEqual([]);

    // 6. 实证站内搜索 100% 直连 pagefind-worker.js（零主线程 pagefind.js 下载、零 HEAD 请求）
    const searchQuery = pickSearchQueryFromPublishedPosts();
    if (viewportWidth >= 1024) {
      const desktopInput = page.locator("[data-search-desktop]");
      await desktopInput.focus();
      await desktopInput.fill(searchQuery);
    } else {
      await page.locator("#search-switch").click();
      await page.locator("[data-search-mobile]").fill(searchQuery);
    }

    await expect(page.locator('[data-search-results] a[href^="/posts/"]').first()).toBeVisible({ timeout: 8000 });
    expect(pagefindWorkerRequests.length).toBeGreaterThanOrEqual(1);
    expect(pagefindWasmRequests.length).toBeGreaterThanOrEqual(1);
    expect(pagefindMainRequests).toEqual([]);
    expect(headRequests).toEqual([]);
  });

  test("本地回环默认不启动 Umami 与 Clarity，避免本地预览与 E2E 污染线上统计", async ({ context, page }) => {
    const blockedRequests: string[] = [];
    const watchedOrigins = [
      defaultProdAnalytics.umami ? new URL(defaultProdAnalytics.umami.src).origin : null,
      defaultProdAnalytics.clarity ? new URL(defaultProdAnalytics.clarity.tagBaseUrl).origin : null,
    ].filter((origin): origin is string => Boolean(origin));

    for (const origin of watchedOrigins) {
      await context.route(`${origin}/**`, async (route) => {
        blockedRequests.push(route.request().url());
        await route.abort();
      });
    }

    await page.goto("/");
    await page.waitForTimeout(500);

    await expect(page.locator('script[data-analytics-provider="umami"]')).toHaveCount(0);
    expect(blockedRequests).toEqual([]);
  });
});
