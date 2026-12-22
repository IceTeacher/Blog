import { expect, test } from "@playwright/test";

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

const UMAMI_PROBE_SCRIPT = `
(() => {
  const scriptEl = document.currentScript;
  const websiteId = scriptEl?.getAttribute("data-website-id") || "";
  const endpoint = "https://umami.example.com/api/send";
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

test.describe("双站点统计模块化、Partytown Worker 与站内搜索 Worker 自证测试", () => {
  test("Umami 在 Partytown Worker 正常运行、换页沙箱存活、Clarity 空闲激活且搜索零主线程引擎加载", async ({
    context,
    page,
  }) => {
    const umamiEvents: CapturedUmamiEvent[] = [];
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

    await context.route("https://umami.example.com/**", async (route) => {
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

      if (req.url().includes("/script.js")) {
        await route.fulfill({
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/javascript; charset=utf-8",
          },
          body: UMAMI_PROBE_SCRIPT,
        });
        return;
      }

      if (req.url().includes("/api/send")) {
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

    await context.route("https://www.clarity.ms/**", async (route) => {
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

    // 1. 实证 Umami 被 Partytown 接管执行且首页 PV 成功送达
    await expect(page.locator('script[data-analytics-provider="umami"]')).toHaveAttribute("type", "text/partytown-x");
    await expect
      .poll(
        () => umamiEvents.some((ev) => ev.type === "event" && !ev.payload?.name && ev.payload?.url?.endsWith("/")),
        { timeout: 8000 },
      )
      .toBe(true);

    // 验证主线程 window.umami.track 经由 Partytown forward 成功在 Worker 执行上报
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
    expect(clarityRequests[0]).toContain("https://www.clarity.ms/tag/example-clarity-id");

    // 3. 实证原地壳层换页（/ -> /about/）时沙箱 iframe 存活、旧页性能信标标题不串页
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
              ev.type === "performance" && ev.payload?.url?.endsWith("/") && ev.payload?.title?.includes("雨后初晴社"),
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

    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(1);
    expect(
      await page.evaluate(() => document.head.querySelectorAll('script[data-analytics-provider="umami"]').length),
    ).toBe(1);

    // 4. 实证跨壳层换页（/about/ -> /404/ -> /）时沙箱 iframe 仍恒为 1（零丢失）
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
    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(1);

    await page.locator('a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => document.body.querySelectorAll('iframe[src*="/~partytown/"]').length)).toBe(1);

    // 5. 实证无废弃 API 警告且无 Clarity 1,600+ 次同步 XHR 风暴
    expect(consoleWarnings).toEqual([]);
    expect(proxytownRequests.length).toBeLessThan(80);

    // 6. 实证站内搜索 100% 直连 pagefind-worker.js（零主线程 pagefind.js 下载、零 HEAD 请求）
    if (viewportWidth >= 1024) {
      const desktopInput = page.locator("[data-search-desktop]");
      await desktopInput.focus();
      await desktopInput.fill("GazeKeep");
    } else {
      await page.locator("#search-switch").click();
      await page.locator("[data-search-mobile]").fill("GazeKeep");
    }

    await expect(page.locator('[data-search-results] a[href*="gazekeep"]').first()).toBeVisible({ timeout: 8000 });
    expect(pagefindWorkerRequests.length).toBeGreaterThanOrEqual(1);
    expect(pagefindWasmRequests.length).toBeGreaterThanOrEqual(1);
    expect(pagefindMainRequests).toEqual([]);
    expect(headRequests).toEqual([]);
  });

  test("本地回环默认不启动 Partytown 与 Clarity，避免本地预览与 E2E 污染线上统计", async ({ context, page }) => {
    const blockedRequests: string[] = [];

    await context.route(/https:\/\/(?:umami\.rainafter\.cn|www\.clarity\.ms)\//, async (route) => {
      blockedRequests.push(route.request().url());
      await route.abort();
    });

    await page.goto("/");
    await page.waitForTimeout(500);

    await expect(page.locator('script[data-analytics-provider="umami"]')).toHaveAttribute("type", "text/partytown");
    expect(blockedRequests).toEqual([]);
  });
});
