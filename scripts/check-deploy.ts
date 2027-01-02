/**
 * EdgeOne 线上部署冒烟验收脚本
 *
 * Why:
 * 1. 验证生产发布后核心页面、SEO 端点、Pagefind 索引、诗词字体、搜索 Worker 与 404 路由均正常生效；
 * 2. 兼容 EdgeOne 临时域名携带的 `eo_token`/`eo_time` 访问参数（转为 Cookie 发送），且报错绝不回显令牌；
 * 3. 内置有限重试以吸收边缘节点新部署传播的短暂延迟。
 */
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { poemRedirects, publicImageFiles } from "../src/plugins/astro/image-paths.ts";
import { pagefindFiles } from "./pagefind-manifest.ts";

export type DeployFetcher = (address: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CheckDeployOptions {
  fetcher?: DeployFetcher;
  attempts?: number;
  delayMs?: number;
  timeoutMs?: number;
  /** 生产环境强制校验首页已挂载统计配置与 Umami 脚本，防止 CI Variables 漏配导致静默失活 */
  requireAnalytics?: boolean;
}

interface ProbeRule {
  path: string;
  status: number;
  location?: string;
  contentType?: string;
  validateBytes?: (body: Buffer) => string | null;
  validateBody?: (body: string) => string | null;
}

// EdgeOne 默认域名可能附带临时访问参数；仅放行这两个键，其余查询视为非法站点根。
const ACCESS_PARAMS = ["eo_token", "eo_time"] as const;
const ASTRO_ASSET_PATTERN = /["'](\/_astro\/[^"'?#]+\.(?:js|css))["']/;

const validateWasm: NonNullable<ProbeRule["validateBytes"]> = (body) => {
  // Pagefind 将 wasm 包在带 pagefind_dcd 前缀的 gzip 内，边缘节点有时已完成解压。
  const data = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body, { maxOutputLength: 8 * 1024 * 1024 }) : body;
  const offset = data.subarray(0, 12).toString() === "pagefind_dcd" ? 12 : 0;
  return data.subarray(offset, offset + 4).toString() === "\u0000asm" ? null : "不是有效的 Pagefind WASM 资源";
};
/** 拦住返回 200 的 HTML 兜底页、错标 MIME 和扩展名伪装。 */
function imageProbe(path: string): ProbeRule {
  const jpeg = path.endsWith(".jpg");
  return {
    path,
    status: 200,
    contentType: jpeg ? "image/jpeg" : "image/webp",
    validateBytes(body) {
      const valid = jpeg
        ? body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff
        : body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP";
      return valid ? null : "图片文件头异常";
    },
  };
}

const PROBES: readonly ProbeRule[] = [
  ...[...publicImageFiles.keys()].map(imageProbe),
  ...poemRedirects.map(({ source, destination, statusCode }) => ({
    path: source,
    location: destination,
    status: statusCode,
  })),
  {
    path: "/",
    status: 200,
    validateBody: (body) => (body.includes("雨后初晴社") ? null : "首页 HTML 缺少站点标题「雨后初晴社」"),
  },
  { path: "/archive/", status: 200 },
  { path: "/about/", status: 200 },
  { path: "/friends/", status: 200 },
  {
    path: "/rss.xml",
    status: 200,
    validateBody: (body) => (body.includes("<rss") ? null : "rss.xml 内容缺少 <rss 根节点"),
  },
  {
    path: "/robots.txt",
    status: 200,
    validateBody: (body) => (body.includes("sitemap-index.xml") ? null : "robots.txt 缺少 sitemap-index.xml 声明"),
  },
  {
    path: "/sitemap-index.xml",
    status: 200,
    validateBody: (body) => (body.includes("<sitemapindex") ? null : "sitemap-index.xml 缺少 <sitemapindex 根节点"),
  },
  { path: "/pagefind/pagefind-entry.json", status: 200 },
  {
    path: "/pagefind/pagefind-worker.js",
    status: 200,
    validateBody: (body) =>
      body.includes("pagefind_version") && !/^\s*</.test(body) ? null : "不是 Pagefind Worker 脚本",
  },
  {
    path: "/fonts/ChenYuluoyan.woff2",
    status: 200,
    validateBody: (body) => (body.length > 0 ? null : "ChenYuluoyan.woff2 响应体为空"),
  },
  { path: "/__edgeone-smoke-404__/", status: 404 },
];

async function probeOnce(
  base: URL,
  cookie: string,
  fetcher: DeployFetcher,
  timeoutMs: number,
  requireAnalytics: boolean,
): Promise<string[]> {
  const errors: string[] = [];
  const headers: Record<string, string> = cookie ? { cookie } : {};
  let astroAssetPath: string | null = null;

  const probes = [...PROBES];
  for (const probe of probes) {
    const targetUrl = new URL(probe.path, base.origin);
    try {
      const response = await fetcher(targetUrl, {
        redirect: "manual",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== probe.status) {
        errors.push(`${probe.path} 返回 ${response.status}，预期 ${probe.status}`);
        continue;
      }

      if (probe.location) {
        const location = response.headers.get("location");
        if (!location || new URL(location, targetUrl).href !== new URL(probe.location, base.origin).href) {
          errors.push(`${probe.path} 未跳转至 ${probe.location}`);
        }
        continue;
      }
      if (
        probe.contentType &&
        response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== probe.contentType
      ) {
        errors.push(`${probe.path} 响应类型应为 ${probe.contentType}`);
      }
      if (probe.path === "/pagefind/pagefind-entry.json") {
        // 每次探测独立解析当前部署的索引，多种语言可共享同一份 WASM。
        const body = await response.text();
        try {
          const files = pagefindFiles(body);
          for (const wasm of new Set(files.map((file) => file.wasm))) {
            probes.push({ path: "/" + wasm, status: 200, validateBytes: validateWasm });
          }
        } catch {
          errors.push(`${probe.path} 校验失败：语言索引无效`);
        }
      } else if (probe.validateBytes) {
        const message = probe.validateBytes(Buffer.from(await response.arrayBuffer()));
        if (message) errors.push(`${probe.path} 校验失败：${message}`);
      } else if (probe.path === "/" || probe.validateBody) {
        const body = await response.text();
        if (probe.validateBody) {
          const message = probe.validateBody(body);
          if (message) errors.push(`${probe.path} 校验失败：${message}`);
        }
        if (probe.path === "/") {
          astroAssetPath = body.match(ASTRO_ASSET_PATTERN)?.[1] ?? null;
          if (requireAnalytics) {
            if (!body.includes('id="analytics-runtime-config"')) {
              errors.push("首页 HTML 缺少 #analytics-runtime-config（生产统计变量可能未注入）");
            }
            if (!body.includes('data-analytics-umami="true"')) {
              errors.push('首页 HTML 缺少 data-analytics-umami="true" 统计挂载标记');
            }
          }
        }
      }
    } catch (error) {
      errors.push(`${probe.path} 请求失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (astroAssetPath) {
    const assetUrl = new URL(astroAssetPath, base.origin);
    try {
      const response = await fetcher(assetUrl, {
        redirect: "manual",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) {
        errors.push(`${astroAssetPath} 返回 ${response.status}，预期 200`);
      } else {
        const body = await response.text();
        if (body.length === 0) errors.push(`${astroAssetPath} 响应体为空`);
      }
    } catch (error) {
      errors.push(`${astroAssetPath} 请求失败：${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (!errors.some((item) => item.startsWith("/ "))) {
    errors.push("首页 HTML 未检测到任何 /_astro/* 静态资产引用");
  }

  return errors;
}

/**
 * 对已部署站点执行多端点冒烟验收，全部通过时返回空数组，否则返回错误明细列表
 */
export async function checkDeploy(
  address: string,
  {
    fetcher = fetch,
    attempts = 6,
    delayMs = 10_000,
    timeoutMs = 15_000,
    requireAnalytics = false,
  }: CheckDeployOptions = {},
): Promise<string[]> {
  let base: URL;
  try {
    base = new URL(address);
  } catch {
    throw new Error("部署地址格式无效，请传入完整的 https:// 站点根地址");
  }

  if (base.protocol !== "https:") {
    throw new Error(`部署地址必须使用 https：${base.protocol}//${base.host}${base.pathname}`);
  }

  const extraParams = [...base.searchParams.keys()].some(
    (key) => !ACCESS_PARAMS.includes(key as (typeof ACCESS_PARAMS)[number]),
  );
  // Why: 报错只输出 origin + pathname，绝不回显 query 参数，避免临时访问令牌写入 CI 日志。
  if (base.pathname !== "/" || extraParams || base.hash) {
    throw new Error(`部署地址必须是站点根：${base.origin}${base.pathname}`);
  }

  const cookie = ACCESS_PARAMS.filter((key) => base.searchParams.has(key))
    .map((key) => `${key}=${base.searchParams.get(key)}`)
    .join("; ");

  let errors: string[] = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    errors = await probeOnce(base, cookie, fetcher, timeoutMs, requireAnalytics);
    if (errors.length === 0) return [];
    if (attempt < attempts) await sleep(delayMs);
  }
  return errors;
}

const isMain = process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      "require-analytics": { type: "boolean", default: false },
    },
  });

  if (!values.url) {
    console.error("用法：node scripts/check-deploy.ts --url <站点根地址> [--require-analytics]");
    process.exit(1);
  }

  const errors = await checkDeploy(values.url, { requireAnalytics: Boolean(values["require-analytics"]) });
  const origin = new URL(values.url).origin;
  if (errors.length > 0) {
    console.error(`[check:deploy] 部署冒烟失败（${origin}）：`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`[check:deploy] 部署冒烟通过：${origin}`);
}
