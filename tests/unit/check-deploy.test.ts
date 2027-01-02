import { describe, expect, test } from "vitest";
import { type DeployFetcher, checkDeploy } from "../../scripts/check-deploy.ts";

interface MockRoute {
  status: number;
  body?: string | Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
}

function createMockFetcher(overrides: Record<string, MockRoute> = {}) {
  const seenCookies: string[] = [];
  const requestedPaths: string[] = [];

  const banner = { status: 200, body: Uint8Array.of(0xff, 0xd8, 0xff), headers: { "Content-Type": "image/jpeg" } };
  const poem = { status: 200, body: "RIFF____WEBP", headers: { "Content-Type": "image/webp" } };
  const routes: Record<string, MockRoute> = {
    "/images/banner.jpg": banner,
    "/images/emails/fuwari/banner.jpg": banner,
    "/poem-card/light.jpg": { status: 301, headers: { Location: "/poem-card/light.webp" } },
    "/poem-card/dark.jpg": { status: 301, headers: { Location: "/poem-card/dark.webp" } },
    "/poem-card/light.webp": poem,
    "/poem-card/dark.webp": poem,
    "/": {
      status: 200,
      body: '<!doctype html><title>雨后初晴社</title><script type="module" src="/_astro/client.abc123.js"></script>',
    },
    "/archive/": { status: 200, body: "archive" },
    "/about/": { status: 200, body: "about" },
    "/friends/": { status: 200, body: "friends" },
    "/rss.xml": { status: 200, body: '<?xml version="1.0"?><rss version="2.0"></rss>' },
    "/robots.txt": { status: 200, body: "Sitemap: https://www.rainafter.cn/sitemap-index.xml" },
    "/sitemap-index.xml": { status: 200, body: '<?xml version="1.0"?><sitemapindex></sitemapindex>' },
    "/pagefind/pagefind-entry.json": {
      status: 200,
      body: JSON.stringify({ version: "1.6.0", languages: { zh: { hash: "zh_1", page_count: 1, wasm: null } } }),
    },
    "/pagefind/pagefind-worker.js": { status: 200, body: 'const pagefind_version="test";' },
    "/pagefind/wasm.unknown.pagefind": { status: 200, body: "\u0000asm" },
    "/fonts/ChenYuluoyan.woff2": { status: 200, body: "wOF2-mock-font" },
    "/__edgeone-smoke-404__/": { status: 404, body: "<h1>404</h1>" },
    "/_astro/client.abc123.js": { status: 200, body: "console.log('ok')" },
    ...overrides,
  };

  const fetcher: DeployFetcher = async (address, init) => {
    const url = new URL(String(address));
    requestedPaths.push(url.pathname);
    const cookie = new Headers(init?.headers).get("cookie");
    if (cookie) seenCookies.push(cookie);
    const matched = routes[url.pathname];
    if (!matched) return new Response("Not Found", { status: 404 });
    return new Response(matched.body ?? "", { status: matched.status, headers: matched.headers });
  };

  return { fetcher, seenCookies, requestedPaths };
}

describe("EdgeOne 线上部署冒烟脚本 checkDeploy", () => {
  test("全部核心路由、静态资产与 404 均正常时返回空错误列表", async () => {
    const { fetcher, requestedPaths } = createMockFetcher();
    const errors = await checkDeploy("https://www.rainafter.cn/", { fetcher, attempts: 1 });

    expect(errors).toEqual([]);
    expect(requestedPaths).toContain("/_astro/client.abc123.js");
    expect(requestedPaths).toContain("/__edgeone-smoke-404__/");
  });

  test("兼容 EdgeOne 临时域名的 eo_token / eo_time 并转为 Cookie 发送", async () => {
    const { fetcher, seenCookies } = createMockFetcher();
    const errors = await checkDeploy("https://blog-abc.edgeone.site/?eo_token=secret123&eo_time=1762500000", {
      fetcher,
      attempts: 1,
    });

    expect(errors).toEqual([]);
    expect(seenCookies.length).toBeGreaterThan(0);
    expect(seenCookies.every((item) => item === "eo_token=secret123; eo_time=1762500000")).toBe(true);
  });

  test("校验非法地址时拒绝执行且报错绝不回显敏感查询令牌", async () => {
    await expect(checkDeploy("http://www.rainafter.cn/")).rejects.toThrow(/https/);

    const badPathErr = await checkDeploy("https://www.rainafter.cn/posts/?eo_token=SUPER_SECRET_TOKEN").catch(
      (err: unknown) => err,
    );
    expect(badPathErr).toBeInstanceOf(Error);
    expect((badPathErr as Error).message).toContain("必须是站点根");
    expect((badPathErr as Error).message).not.toContain("SUPER_SECRET_TOKEN");

    const badQueryErr = await checkDeploy("https://www.rainafter.cn/?eo_token=SUPER_SECRET_TOKEN&foo=bar").catch(
      (err: unknown) => err,
    );
    expect(badQueryErr).toBeInstanceOf(Error);
    expect((badQueryErr as Error).message).toContain("必须是站点根");
    expect((badQueryErr as Error).message).not.toContain("SUPER_SECRET_TOKEN");
  });

  test("精准报告 404 路由失效、Pagefind JSON 损坏与 /_astro 资源异常", async () => {
    const { fetcher } = createMockFetcher({
      "/__edgeone-smoke-404__/": { status: 200, body: "wrong fallback" },
      "/pagefind/pagefind-entry.json": { status: 200, body: "not-json" },
      "/_astro/client.abc123.js": { status: 502, body: "" },
    });

    const errors = await checkDeploy("https://www.rainafter.cn/", { fetcher, attempts: 1 });
    expect(errors.some((item) => item.includes("/__edgeone-smoke-404__/"))).toBe(true);
    expect(errors.some((item) => item.includes("pagefind-entry.json 校验失败"))).toBe(true);
    expect(errors.some((item) => item.includes("/_astro/client.abc123.js"))).toBe(true);
  });

  test("启用 requireAnalytics 时应拦截漏注入统计脚本的首页并在完整注入时通过", async () => {
    const missing = createMockFetcher();
    const missingErrors = await checkDeploy("https://www.rainafter.cn/", {
      fetcher: missing.fetcher,
      attempts: 1,
      requireAnalytics: true,
    });
    expect(missingErrors.some((item) => item.includes("analytics-runtime-config"))).toBe(true);
    expect(missingErrors.some((item) => item.includes('data-analytics-umami="true"'))).toBe(true);

    const present = createMockFetcher({
      "/": {
        status: 200,
        body: '<!doctype html><title>雨后初晴社</title><script id="analytics-runtime-config" data-analytics-umami="true">{}</script><script type="module" src="/_astro/client.abc123.js"></script>',
      },
    });
    const okErrors = await checkDeploy("https://www.rainafter.cn/", {
      fetcher: present.fetcher,
      attempts: 1,
      requireAnalytics: true,
    });
    expect(okErrors).toEqual([]);
  });

  test("边缘节点短暂传播失败后可通过重试收敛成功", async () => {
    let calls = 0;
    const base = createMockFetcher();
    const flakyFetcher: DeployFetcher = async (address, init) => {
      calls += 1;
      if (calls === 1) return new Response("Service Unavailable", { status: 503 });
      return base.fetcher(address, init);
    };

    const errors = await checkDeploy("https://www.rainafter.cn/", {
      fetcher: flakyFetcher,
      attempts: 2,
      delayMs: 1,
    });
    expect(errors).toEqual([]);
  });
});

test("搜索脚本或 WASM 返回 200 HTML 时应判定部署失败", async () => {
  const { fetcher } = createMockFetcher({
    "/pagefind/pagefind-worker.js": { status: 200, body: "<html>fallback</html>" },
    "/pagefind/wasm.unknown.pagefind": { status: 200, body: "<html>fallback</html>" },
  });
  const errors = await checkDeploy("https://www.rainafter.cn/", { fetcher, attempts: 1 });
  expect(errors.some((item) => item.includes("pagefind-worker.js"))).toBe(true);
  expect(errors.some((item) => item.includes("wasm.unknown.pagefind"))).toBe(true);
});

test("从索引选择并去重语言专属 WASM", async () => {
  const zh = { hash: "zh_1", page_count: 1, wasm: "zh" };
  const { fetcher, requestedPaths } = createMockFetcher({
    "/pagefind/pagefind-entry.json": { status: 200, body: JSON.stringify({ languages: { zh, cn: zh } }) },
    "/pagefind/wasm.zh.pagefind": { status: 200, body: "pagefind_dcd\u0000asm" },
  });
  expect(await checkDeploy("https://www.rainafter.cn/", { fetcher, attempts: 1 })).toEqual([]);
  expect(requestedPaths.filter((item) => item.includes("/wasm."))).toEqual(["/pagefind/wasm.zh.pagefind"]);
});

test("旧图跳错主题、邮件图伪成功、WebP 类型错误均应拦截", async () => {
  const { fetcher } = createMockFetcher({
    "/poem-card/light.jpg": { status: 301, headers: { Location: "/poem-card/dark.webp" } },
    "/images/emails/fuwari/banner.jpg": { status: 200, body: "<html/>", headers: { "Content-Type": "image/jpeg" } },
    "/poem-card/dark.webp": { status: 200, body: "RIFF____WEBP", headers: { "Content-Type": "image/jpeg" } },
  });
  const errors = await checkDeploy("https://www.rainafter.cn/", { fetcher, attempts: 1 });
  expect(errors).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/light\.jpg 未跳转/),
      expect.stringMatching(/fuwari\/banner\.jpg 校验失败/),
      expect.stringMatching(/dark\.webp 响应类型/),
    ]),
  );
});
