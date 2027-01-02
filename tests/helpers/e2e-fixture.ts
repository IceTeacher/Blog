/**
 * Playwright E2E 共享 Fixture：真实只读网络还原 + 跨 Worker 通读缓存 + 写操作隔离
 *
 * Why:
 * 1. 此前全局 `route.abort()` 拦截了全部外链图片与视频，导致正文媒体永远无法真实解码，
 *    使 `0×0 -> 520px` 图片塌陷与 `150px -> 450px` 视频跳变等真实冷启动布局偏移在 E2E 中完全漏检；
 * 2. 本 Fixture 默认放行所有只读外部内容请求（图床图片、SVG、MP4 视频等），最大程度还原真实用户环境；
 *    同时对只读外链 `image` / `font` / `media` 提供跨 Worker 进程共享的短时通读磁盘缓存（首次真实拉取、
 *    原样字节回放，并对视频按 RFC 9110 返回真实 `206 Partial Content` 分片），彻底避免 80+ 独立无痕
 *    BrowserContext 在数秒内对同一批图床/MP4 重复发起上百次 Range 请求而触发 EdgeOne CC 限流（HTTP 567）；
 * 3. 精准拦截两类必须隔离的边界：
 *    - `*.e2e.invalid` 虚构测试统计域名（避免无意义 DNS 报错，专项统计测试可通过后注册路由接管）；
 *    - 发往非回环域名的写操作（POST/PUT/PATCH/DELETE），彻底防止 E2E 误向线上评论库或统计服务写入脏数据。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test as base, type Route } from "@playwright/test";

export const EXTERNAL_HTTP_URL_PATTERN =
  /^https?:\/\/(?!127\.0\.0\.1(?::\d+)?(?:\/|$)|localhost(?::\d+)?(?:\/|$)|\[::1\](?::\d+)?(?:\/|$))/i;

const FAKE_E2E_HOST_PATTERN = /^https?:\/\/[^/]*\.e2e\.invalid(?:\/|$)/i;
const MUTATING_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CACHEABLE_RESOURCE_TYPES = new Set(["image", "font", "media"]);
const CACHE_DIR = path.join(os.tmpdir(), "rainafter-blog-e2e-net-cache");
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_BYTES = 16 * 1024 * 1024;
const OPEN_RANGE_CHUNK_BYTES = 1024 * 1024;
const HOP_BY_HOP_HEADERS = new Set([
  "content-encoding",
  "transfer-encoding",
  "content-length",
  "content-range",
  "connection",
]);

interface CachedEntryMeta {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly savedAt: number;
}

interface CachedPayload {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: Buffer;
}

function getCachePaths(url: string): { metaPath: string; bodyPath: string; lockPath: string } {
  const hash = crypto.createHash("sha256").update(url).digest("hex");
  return {
    metaPath: path.join(CACHE_DIR, `${hash}.json`),
    bodyPath: path.join(CACHE_DIR, `${hash}.bin`),
    lockPath: path.join(CACHE_DIR, `${hash}.lock`),
  };
}

function readDiskCache(url: string): CachedPayload | null {
  try {
    const { metaPath, bodyPath } = getCachePaths(url);
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as CachedEntryMeta;
    if (Date.now() - meta.savedAt > CACHE_TTL_MS) return null;
    const body = fs.readFileSync(bodyPath);
    return { status: meta.status, headers: meta.headers, body };
  } catch {
    return null;
  }
}

function writeDiskCache(url: string, status: number, headers: Record<string, string>, body: Buffer): void {
  if (status !== 200 || body.length === 0 || body.length > MAX_CACHE_BYTES) return;
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const { metaPath, bodyPath } = getCachePaths(url);
    const suffix = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    const tmpBody = `${bodyPath}.${suffix}.tmp`;
    const tmpMeta = `${metaPath}.${suffix}.tmp`;
    fs.writeFileSync(tmpBody, body);
    fs.renameSync(tmpBody, bodyPath);
    const meta: CachedEntryMeta = { status, headers, savedAt: Date.now() };
    fs.writeFileSync(tmpMeta, JSON.stringify(meta));
    fs.renameSync(tmpMeta, metaPath);
  } catch {
    // 缓存写入失败不阻断真实网络回放
  }
}

function sanitizeResponseHeaders(rawHeaders: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      clean[key] = value;
    }
  }
  return clean;
}

function stripRangeHeader(rawHeaders: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (key.toLowerCase() !== "range") {
      clean[key] = value;
    }
  }
  return clean;
}

async function fulfillWithOptionalRange(route: Route, payload: CachedPayload, rangeHeader?: string): Promise<void> {
  if (!rangeHeader || payload.status !== 200) {
    await route.fulfill(payload);
    return;
  }

  const matched = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  if (!matched) {
    await route.fulfill(payload);
    return;
  }

  const total = payload.body.length;
  const start = Number.parseInt(matched[1]!, 10);
  if (Number.isNaN(start) || start >= total) {
    await route.fulfill({
      status: 416,
      headers: { ...payload.headers, "content-range": `bytes */${total}` },
      body: Buffer.alloc(0),
    });
    return;
  }

  const requestedEnd = matched[2] ? Number.parseInt(matched[2], 10) : start + OPEN_RANGE_CHUNK_BYTES - 1;
  const end = Math.min(total - 1, Math.max(start, requestedEnd));
  const slice = payload.body.subarray(start, end + 1);
  await route.fulfill({
    status: 206,
    headers: {
      ...payload.headers,
      "accept-ranges": "bytes",
      "content-range": `bytes ${start}-${end}/${total}`,
    },
    body: slice,
  });
}

async function acquireOrWaitDiskCache(url: string): Promise<{ cached: CachedPayload | null; releaseLock: () => void }> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const { lockPath } = getCachePaths(url);
  const deadline = Date.now() + 12_000;

  while (Date.now() < deadline) {
    const existing = readDiskCache(url);
    if (existing) {
      return { cached: existing, releaseLock: () => {} };
    }
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.closeSync(fd);
      return {
        cached: null,
        releaseLock: () => {
          fs.rmSync(lockPath, { force: true });
        },
      };
    } catch {
      // 清理超过 30 秒的陈旧锁文件，避免异常中断死锁
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > 30_000) {
          fs.rmSync(lockPath, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  return { cached: readDiskCache(url), releaseLock: () => {} };
}

async function handleReadThroughAsset(route: Route, reqUrl: string, rangeHeader?: string): Promise<void> {
  const { cached, releaseLock } = await acquireOrWaitDiskCache(reqUrl);
  if (cached) {
    await fulfillWithOptionalRange(route, cached, rangeHeader);
    return;
  }

  try {
    const fetchHeaders = rangeHeader ? stripRangeHeader(route.request().headers()) : undefined;
    let response = await route.fetch(fetchHeaders ? { headers: fetchHeaders } : undefined);
    if (response.status() === 567) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response = await route.fetch(fetchHeaders ? { headers: fetchHeaders } : undefined);
    }

    const status = response.status();
    const headers = sanitizeResponseHeaders(response.headers());
    const body = await response.body();
    writeDiskCache(reqUrl, status, headers, body);
    await fulfillWithOptionalRange(route, { status, headers, body }, rangeHeader);
  } finally {
    releaseLock();
  }
}

export const test = base.extend({
  context: async ({ context, baseURL }, use, testInfo) => {
    const failures: string[] = [];
    // 浏览器网络报错由 response/requestfailed 分类，避免把主动模拟的外站断图记成脚本异常。
    context.on("weberror", (event) => failures.push(event.error().stack ?? event.error().message));
    context.on("console", (msg) => {
      if (msg.type() !== "error" || msg.text().startsWith("Failed to load resource:")) return;
      failures.push(`${msg.location().url} ${msg.text()}`);
    });
    const origin = new URL(baseURL!).origin;
    context.on("response", (res) => {
      const url = new URL(res.url());
      if (url.origin !== origin || res.status() < 400) return;
      if (url.pathname === "/404/" && res.status() === 404) return;
      failures.push(`${res.status()} ${url.href}`);
    });
    context.on("requestfailed", (req) => {
      if (!req.url().startsWith(origin + "/") || !["script", "stylesheet", "font"].includes(req.resourceType())) return;
      const reason = req.failure()?.errorText ?? "unknown";
      if (!/ERR_ABORTED|NS_BINDING_ABORTED|cancelled|canceled/i.test(reason)) failures.push(`${reason} ${req.url()}`);
    });
    const blockedExternalWrites: string[] = [];

    await context.route(EXTERNAL_HTTP_URL_PATTERN, async (route) => {
      const request = route.request();
      const reqUrl = request.url();
      const method = request.method().toUpperCase();

      if (FAKE_E2E_HOST_PATTERN.test(reqUrl)) {
        await route.abort();
        return;
      }

      if (MUTATING_HTTP_METHODS.has(method)) {
        blockedExternalWrites.push(`${method} ${reqUrl}`);
        await route.abort();
        return;
      }

      if (method === "GET" && CACHEABLE_RESOURCE_TYPES.has(request.resourceType())) {
        try {
          const rangeHeader = request.headers().range;
          await handleReadThroughAsset(route, reqUrl, rangeHeader);
        } catch {
          // 页面在资源抓取期间关闭或取消导航时，静默忽略瞬态中止异常
          await route.abort().catch(() => {});
        }
        return;
      }

      await route.continue();
    });

    await use(context);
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
    expect.soft(failures, "未预期的页面异常或同源资源错误").toEqual([]);

    expect(
      blockedExternalWrites,
      "E2E 禁止向真实公网端点发出写操作（POST/PUT/PATCH/DELETE），如需测试写入路径请在用例内使用 route.fulfill 局部隔离",
    ).toEqual([]);
  },
});

export { expect };
export type { BrowserContext, Locator, Page, Route } from "@playwright/test";
