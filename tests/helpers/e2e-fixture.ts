/** 公网只读，公开图床按区间复用。冷启动专项直接交由浏览器请求。 */
import { setTimeout as delay } from "node:timers/promises";
import { fetchMedia } from "./media-cache";
import { expect, test as base, type Request } from "@playwright/test";
export const EXTERNAL_HTTP_URL_PATTERN =
  /^https?:\/\/(?!127\.0\.0\.1(?::\d+)?(?:\/|$)|localhost(?::\d+)?(?:\/|$)|\[::1\](?::\d+)?(?:\/|$))/i;

const FAKE_E2E_HOST_PATTERN = /^https?:\/\/[^/]*\.e2e\.invalid(?:\/|$)/i;
const MUTATING_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CACHEABLE_RESOURCE_TYPES = new Set(["image", "font", "media"]);
const CANCELLED_ERR_RE = /closed|disposed|cancel|aborted|interrupted|NS_BINDING/i;
const TEARDOWN_DRAIN_MS = 10_000;
const owned = (r: Request) =>
  new URL(r.url()).origin === "https://resource.rainafter.cn" && CACHEABLE_RESOURCE_TYPES.has(r.resourceType());
export const test = base.extend({
  context: async ({ context, baseURL }, use, testInfo) => {
    const failures: string[] = [];
    const live = process.env.E2E_LIVE === "1";
    const events: { kind: string; bytes: number; url: string; type: string; ms: number }[] = [];
    const terminated = new WeakSet<Request>();
    const proxied = new WeakSet<Request>();
    const seen = new WeakSet<Request>();
    const pending = new Set<Promise<void>>();
    const started = new WeakMap<Request, number>();
    let closing = false;
    context.on("request", (r) => started.set(r, Date.now()));
    const record = (r: Request, kind: string, bytes = 0) =>
      events.push({
        kind,
        bytes,
        url: new URL(r.url()).host + new URL(r.url()).pathname,
        type: r.resourceType(),
        ms: Date.now() - (started.get(r) ?? Date.now()),
      });
    context.on("requestfinished", (r) => {
      if (!EXTERNAL_HTTP_URL_PATTERN.test(r.url())) return;
      if (!seen.has(r)) {
        record(r, "mock");
        return;
      }
      if (!proxied.has(r)) {
        const task = r
          .sizes()
          .then((size) => {
            if (size.responseBodySize < 0) record(r, "unknown");
            else record(r, "direct", size.responseBodySize);
          })
          .catch(() => {
            record(r, "unknown");
          });
        pending.add(task);
        void task.finally(() => pending.delete(task));
      }
    });
    // 浏览器网络报错由 response/requestfailed 分类，避免把主动模拟的外站断图记成脚本异常。
    context.on("weberror", (event) => {
      if (!closing) failures.push(event.error().stack ?? event.error().message);
    });
    context.on("console", (msg) => {
      if (closing || msg.type() !== "error" || msg.text().startsWith("Failed to load resource:")) return;
      failures.push(`${msg.location().url} ${msg.text()}`);
    });
    const origin = new URL(baseURL!).origin;
    context.on("response", (res) => {
      if (closing) return;
      const url = new URL(res.url());
      if (owned(res.request()) && seen.has(res.request()) && res.status() >= 400)
        failures.push(`HTTP ${res.status()} ${url.pathname}`);
      if (url.origin !== origin || res.status() < 400) return;
      if (url.pathname === "/404/" && res.status() === 404) return;
      failures.push(`${res.status()} ${url.href}`);
    });
    context.on("requestfailed", (req) => {
      if (terminated.has(req)) return;
      if (EXTERNAL_HTTP_URL_PATTERN.test(req.url())) {
        const cause = req.failure()?.errorText ?? "unknown";
        const cancelled = CANCELLED_ERR_RE.test(cause);
        record(req, !seen.has(req) ? "mock-abort" : cancelled ? "cancelled" : "failed");
        if (!closing && owned(req) && seen.has(req) && !cancelled)
          failures.push(cause + " " + new URL(req.url()).pathname);
      }
      if (
        closing ||
        !req.url().startsWith(origin + "/") ||
        !["script", "stylesheet", "font"].includes(req.resourceType())
      )
        return;
      const reason = req.failure()?.errorText ?? "unknown";
      if (!CANCELLED_ERR_RE.test(reason)) failures.push(`${reason} ${req.url()}`);
    });
    const blockedExternalWrites: string[] = [];

    await context.route(EXTERNAL_HTTP_URL_PATTERN, async (route) => {
      const request = route.request();
      if (closing) {
        terminated.add(request);
        await route.abort().catch(() => {});
        return;
      }
      seen.add(request);
      const reqUrl = request.url();
      const method = request.method().toUpperCase();

      if (FAKE_E2E_HOST_PATTERN.test(reqUrl)) {
        record(request, "blocked-analytics");
        terminated.add(request);
        await route.abort();
        return;
      }

      if (MUTATING_HTTP_METHODS.has(method)) {
        record(request, "blocked-write");
        blockedExternalWrites.push(`${method} ${reqUrl}`);
        terminated.add(request);
        await route.abort();
        return;
      }

      if (
        !live &&
        method === "GET" &&
        owned(request) &&
        !/[?&](?:sign|token|q-sign-[^=]+|x-cos-[^=]+|authorization)=/i.test(reqUrl) &&
        !(await request.headerValue("authorization")) &&
        !(await request.headerValue("cookie"))
      ) {
        if (closing) {
          terminated.add(request);
          await route.abort().catch(() => {});
          return;
        }
        // WHY：将已发起的回源下载纳入 pending，确保用例收尾前完成落盘与流量记账，
        // 避免 context.close() 中途掐断已出站请求导致缓存永远缺失、后续用例反复回源且报告漏计。
        proxied.add(request);
        const task = (async () => {
          let payload;
          try {
            payload = await fetchMedia(route, (kind, bytes) => record(request, kind, bytes));
          } catch (error) {
            record(request, "error");
            if (!closing && !CANCELLED_ERR_RE.test(String(error)))
              failures.push(new URL(reqUrl).pathname + " " + String(error).split("\n")[0]);
            terminated.add(request);
            await route.abort().catch(() => {});
            return;
          }
          await route.fulfill(payload).catch((error) => {
            if (!CANCELLED_ERR_RE.test(String(error))) record(request, "fulfill-error");
          });
        })();
        pending.add(task);
        void task.finally(() => pending.delete(task));
        await task;
        return;
      }

      await route.continue();
    });

    await use(context);
    closing = true;
    const drain = (async () => {
      while (pending.size) await Promise.allSettled(pending);
      return true;
    })();
    const drained = await Promise.race([drain, delay(TEARDOWN_DRAIN_MS, false)]);
    if (!drained)
      events.push({ kind: "drain-timeout", bytes: 0, url: "fixture/teardown", type: "other", ms: TEARDOWN_DRAIN_MS });
    await testInfo.attach("network", {
      body: Buffer.from(JSON.stringify({ live, events })),
      contentType: "application/json",
    });
    if (failures.length || testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach("page-diagnostics", {
        body: JSON.stringify(
          { failures, pages: context.pages().map((page) => page.url()), blockedExternalWrites },
          null,
          2,
        ),
        contentType: "application/json",
      });
    }
    expect.soft(failures, "未预期的页面、同源资源或图床错误").toEqual([]);

    expect(
      blockedExternalWrites,
      "E2E 禁止向真实公网端点发出写操作（POST/PUT/PATCH/DELETE），如需测试写入路径请在用例内使用 route.fulfill 局部隔离",
    ).toEqual([]);
  },
});

export { expect };
export type { BrowserContext, Locator, Page, Route } from "@playwright/test";
