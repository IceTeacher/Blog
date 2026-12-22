/**
 * EdgeOne Makers 上传目录打包约束与校验纯函数
 *
 * Why:
 * 1. `edgeone makers build` 未收到 `ENV_STR` 时可能将进程环境变量写入构建上下文（edgeone 1.6.47 实测）；
 *    本模块强制传入空的 `ENV_STR` 并收窄子进程环境变量，阻断部署令牌等凭据泄漏；
 * 2. 本博客为纯 SSG 静态站点，产出包含强哈希资产（/_astro/*、Pagefind 分片）与固定文件名资产
 *    （pagefind-entry.json、诗词子集字体、Partytown SW），必须在打包期强制校验路由与缓存头契约。
 */

export const EDGEONE_BUILD_ARGS = ["makers", "build", "--ENV_STR={}"] as const;

export const EDGEONE_API_ENDPOINTS = [
  { region: "china", label: "中国站", url: "https://pages-api.cloud.tencent.com/v1" },
  { region: "global", label: "国际站", url: "https://pages-api.edgeone.ai/v1" },
] as const;

export type EdgeoneApiRegion = (typeof EDGEONE_API_ENDPOINTS)[number]["region"];

export interface EdgeoneEndpointProbe {
  region: EdgeoneApiRegion;
  url: string;
  status: number | null;
  elapsedMs: number;
  logUuid?: string;
  error?: string;
}

export const REQUIRED_DIST_FILES = [
  "index.html",
  "404.html",
  "rss.xml",
  "robots.txt",
  "sitemap-index.xml",
  "pagefind/pagefind-entry.json",
  "fonts/ChenYuluoyan.woff2",
  "~partytown/partytown.js",
] as const;

export const IMMUTABLE_HEADER_SOURCES = [
  "/_astro/*",
  "/pagefind/fragment/*",
  "/pagefind/index/*",
  "/pagefind/*.pf_meta",
] as const;

export const NON_IMMUTABLE_HEADER_SOURCES = [
  "/pagefind/pagefind-entry.json",
  "/pagefind/pagefind-worker.js",
  "/pagefind/wasm.unknown.pagefind",
  "/fonts/*",
  "/~partytown/*",
] as const;

export interface EdgeoneHeaderEntry {
  key?: string;
  value?: string;
}

export interface EdgeoneHeaderRule {
  source?: string;
  headers?: EdgeoneHeaderEntry[];
}

export interface EdgeoneRouteEntry {
  handle?: string;
  src?: string;
  dest?: string;
  "server-name"?: string;
  status?: number;
}

export interface EdgeoneRouteFile {
  routes?: EdgeoneRouteEntry[];
  conf?: {
    headers?: EdgeoneHeaderRule[];
  };
}

/**
 * 构造仅包含工具链运行必需键的最小子进程环境，防止部署凭据进入 EdgeOne 构建过程
 */
export function edgeoneChildEnv(parent: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {
    PATH: parent.PATH ?? "",
    HOME: parent.HOME ?? "",
  };
  if (parent.TMPDIR) env.TMPDIR = parent.TMPDIR;
  env.CI = "true";
  return env;
}

/**
 * 扫描产物体中是否出现父进程环境变量值（仅返回变量名，绝不回显密文值）
 */
export function findLeakedEnv(bundle: string, parent: NodeJS.ProcessEnv, allowed: Record<string, string>): string[] {
  const passed = new Set(Object.values(allowed));
  return Object.entries(parent)
    .filter(([, value]) => Boolean(value && value.length >= 8 && !passed.has(value) && bundle.includes(value)))
    .map(([name]) => name);
}

function getCacheControl(headers: readonly EdgeoneHeaderRule[] | undefined, source: string): string | undefined {
  const rule = headers?.find((item) => item.source === source);
  return rule?.headers?.find((header) => header.key?.toLowerCase() === "cache-control")?.value;
}

/**
 * 校验 EdgeOne 缓存头契约：指纹资源启用 immutable，固定文件名资源禁止 immutable
 */
export function assertEdgeoneHeaders(headers: readonly EdgeoneHeaderRule[] | undefined): void {
  if (!Array.isArray(headers) || headers.length === 0) {
    throw new Error("EdgeOne 配置缺少 headers 缓存策略规则");
  }

  for (const source of IMMUTABLE_HEADER_SOURCES) {
    const value = getCacheControl(headers, source);
    if (!value || !/\bimmutable\b/i.test(value)) {
      throw new Error(`指纹资源 ${source} 必须配置 immutable 强缓存，当前为：${value ?? "未配置"}`);
    }
  }

  for (const source of NON_IMMUTABLE_HEADER_SOURCES) {
    const value = getCacheControl(headers, source);
    if (!value) {
      throw new Error(`易变静态资源 ${source} 缺少显式 Cache-Control 配置`);
    }
    if (/\bimmutable\b/i.test(value)) {
      throw new Error(`非哈希易变资源 ${source} 禁止配置 immutable，当前为：${value}`);
    }
  }
}

/**
 * 校验 `edgeone makers generate-routes` 生成的 routes.json 是否保留静态文件系统、404 路由与缓存头
 */
export function assertEdgeoneRoutes(value: unknown): void {
  if (!value || typeof value !== "object") {
    throw new Error("routes.json 缺失或格式无效");
  }

  const { routes = [], conf = {} } = value as EdgeoneRouteFile;
  if (!routes.some((route) => route.handle === "filesystem")) {
    throw new Error("routes.json 缺少 filesystem 静态资源处理规则");
  }

  const fallback404 = routes.find(
    (route) => route.src === "/.*" && route.dest === "/404.html" && route["server-name"] === "file",
  );
  if (fallback404?.status !== 404) {
    throw new Error(`routes.json 缺少 404.html 自定义状态码路由：${JSON.stringify(fallback404 ?? null)}`);
  }

  assertEdgeoneHeaders(conf.headers);
}

/**
 * 结合 API 连通性探针与 CLI 日志归因 EdgeOne 部署失败原因
 *
 * Why: EdgeOne CLI 在区域探测与令牌校验阶段默认先访问中国站 API，若遭遇 HTTP 522（海外边缘节点回源超时），
 * CLI 会吞掉 522 并回退国际站，最终抛出具有误导性的 `Invalid EDGEONE_PAGES_API_TOKEN`。
 * 通过无令牌连通性探针可准确区分「边缘回源 522 / 网络不可达」与「令牌本身失效」。
 */
export function diagnoseEdgeoneDeployFailure(probes: readonly EdgeoneEndpointProbe[], cliLog: string): string[] {
  const lines: string[] = [];
  for (const probe of probes) {
    const label = probe.region === "china" ? "中国站" : "国际站";
    const statusText = probe.status !== null ? `HTTP ${probe.status}` : `网络异常（${probe.error ?? "unknown"}）`;
    const uuidPart = probe.logUuid ? `，eo-log-uuid=${probe.logUuid}` : "";
    lines.push(`[diagnose:edgeone] ${label} ${probe.url} -> ${statusText}（${probe.elapsedMs}ms${uuidPart}）`);
  }

  const chinaProbe = probes.find((item) => item.region === "china");
  const globalProbe = probes.find((item) => item.region === "global");
  const has522 =
    chinaProbe?.status === 522 || globalProbe?.status === 522 || /\bstatus code 522\b|\b522\b/i.test(cliLog);
  const hasTokenError = /Invalid EDGEONE_PAGES_API_TOKEN/i.test(cliLog);

  if (has522) {
    lines.push(
      "[diagnose:edgeone] 根因判定：EdgeOne 边缘节点回源超时（HTTP 522），CLI 回退至另一站点后抛出的 Invalid EDGEONE_PAGES_API_TOKEN 为连带误导报错。",
    );
    lines.push(
      "[diagnose:edgeone] 建议处理：1) 为 production 环境配置可稳定访问国内站点的 Secret `EDGEONE_HTTPS_PROXY`；2) 或设置 Variable `DEPLOY_RUNNER` 指向国内自托管 Runner；3) 亦可携上方 eo-log-uuid 联系腾讯云支持或使用本地 `pnpm run deploy:edgeone` 应急发布。",
    );
  } else if (chinaProbe && chinaProbe.status !== 200) {
    lines.push(
      `[diagnose:edgeone] 根因判定：无法正常连通 EdgeOne 中国站 API（${chinaProbe.status ?? chinaProbe.error ?? "unknown"}），请检查网络连通性或代理配置。`,
    );
  } else if (hasTokenError && chinaProbe?.status === 200 && globalProbe?.status === 200) {
    lines.push(
      "[diagnose:edgeone] 根因判定：中国站与国际站 API 均连通正常（HTTP 200），请核对 GitHub Secret `EDGEONE_API_TOKEN` 是否填写正确、未过期且与项目所在站点一致。",
    );
  } else {
    lines.push("[diagnose:edgeone] 未命中已知 522/令牌模式，请结合上方 EdgeOne CLI 完整输出进一步排查。");
  }

  return lines;
}
