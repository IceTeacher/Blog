/**
 * Playwright E2E 共享 Fixture：全局默认拦截外部公网请求并强制零公网泄漏断言
 *
 * Why:
 * 1. 此前依赖各用例手动调用 `abortExternalRequests(page)`，一旦漏写便会在 GitHub 海外 Runner
 *    访问国内图床或友链头像时触发 `networkidle` 30s 超时；
 * 2. 在 `context` 层默认注册非回环外网兜底中止路由，同时保留 Playwright 后注册优先（LIFO）与
 *    `page.route > context.route` 规则，不干扰各用例按需叠加测试桩；
 * 3. 通过 `response.serverAddr()` 核验每次非本机响应（`route.fulfill` 返回 `null`，真实公网连接
 *    返回远端 IP），在用例结束时强制断言 `leakedExternalRequests === []`，杜绝隐式公网依赖。
 */
import { expect, test as base } from "@playwright/test";

export const EXTERNAL_HTTP_URL_PATTERN =
  /^https?:\/\/(?!127\.0\.0\.1(?::\d+)?(?:\/|$)|localhost(?::\d+)?(?:\/|$)|\[::1\](?::\d+)?(?:\/|$))/i;

export const test = base.extend({
  context: async ({ context }, use) => {
    const leakedExternalRequests: string[] = [];
    const pendingAddrChecks: Promise<void>[] = [];

    await context.route(EXTERNAL_HTTP_URL_PATTERN, async (route) => {
      await route.abort();
    });

    context.on("response", (response) => {
      const reqUrl = response.url();
      if (!EXTERNAL_HTTP_URL_PATTERN.test(reqUrl)) return;

      const check = response
        .serverAddr()
        .then((addr) => {
          if (addr) {
            leakedExternalRequests.push(`${response.status()} ${reqUrl} (${addr.ipAddress}:${addr.port})`);
          }
        })
        .catch(() => {
          // 页面或上下文关闭后忽略底层连接元信息查询异常
        });
      pendingAddrChecks.push(check);
    });

    await use(context);
    await Promise.allSettled(pendingAddrChecks);

    expect(
      leakedExternalRequests,
      "E2E 用例禁止向真实公网发出未拦截的 HTTP 请求（请使用 route.fulfill 或 route.fallback，禁止对公网使用 route.continue）",
    ).toEqual([]);
  },
});

export { expect };
export type { BrowserContext, Locator, Page, Route } from "@playwright/test";
