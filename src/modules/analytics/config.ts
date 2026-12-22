import { siteConfig } from "@config/site";
import type { AnalyticsDefaults, AnalyticsEnvInput, AnalyticsRuntimePayload, ResolvedAnalyticsConfig } from "./types";

/**
 * Partytown 运行时静态资源默认挂载前缀（与 `src/plugins/astro-partytown.ts` 保持一致）
 */
export const DEFAULT_PARTYTOWN_LIB_PATH = "/~partytown/";

/**
 * Microsoft Clarity 官方标签脚本基准地址
 */
export const DEFAULT_CLARITY_TAG_BASE_URL = "https://www.clarity.ms/tag/";

/**
 * Clarity 在 `window.load` 后的首屏 LCP 稳定缓冲时间（ms）
 *
 * Why: 实机 4× CPU 移动端火焰图显示，若在 `window.load` 后首个空闲片立即注入 74.3 KB `clarity.js`，
 * 其评估长任务（~80ms）仍可能抢在懒加载首图 LCP（~916–1036ms）之前执行；
 * 增加 1200ms 缓冲（首次用户交互可立即唤醒）可将 Clarity 彻底移出移动端首屏关键渲染窗口。
 */
export const DEFAULT_CLARITY_POST_LOAD_DELAY_MS = 1200;

/**
 * Clarity 空闲调度最大等待超时（ms），确保长期高负载页面最终仍能完成上报激活
 */
export const DEFAULT_CLARITY_IDLE_TIMEOUT_MS = 3500;

const VALID_CLARITY_ID_PATTERN = /^[0-9A-Za-z_-]{4,32}$/;
const VALID_SCRIPT_URL_PATTERN = /^(?:https?:\/\/|\/)[^\s"'<>]+$/;
const VALID_UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DISABLED_TOKENS = new Set(["false", "off", "0"]);
const ENABLED_TOKENS = new Set(["true", "on", "1"]);

function readRuntimeAnalyticsEnv(): AnalyticsEnvInput {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env;
  const procEnv = typeof process !== "undefined" ? process.env : undefined;
  return {
    PUBLIC_ANALYTICS_ENABLE:
      (typeof metaEnv?.PUBLIC_ANALYTICS_ENABLE === "string" ? metaEnv.PUBLIC_ANALYTICS_ENABLE : undefined) ??
      procEnv?.PUBLIC_ANALYTICS_ENABLE,
    PUBLIC_CLARITY_ID:
      (typeof metaEnv?.PUBLIC_CLARITY_ID === "string" ? metaEnv.PUBLIC_CLARITY_ID : undefined) ??
      procEnv?.PUBLIC_CLARITY_ID,
    PUBLIC_UMAMI_SCRIPT_URL:
      (typeof metaEnv?.PUBLIC_UMAMI_SCRIPT_URL === "string" ? metaEnv.PUBLIC_UMAMI_SCRIPT_URL : undefined) ??
      procEnv?.PUBLIC_UMAMI_SCRIPT_URL,
    PUBLIC_UMAMI_WEBSITE_ID:
      (typeof metaEnv?.PUBLIC_UMAMI_WEBSITE_ID === "string" ? metaEnv.PUBLIC_UMAMI_WEBSITE_ID : undefined) ??
      procEnv?.PUBLIC_UMAMI_WEBSITE_ID,
    PROD: typeof metaEnv?.PROD === "boolean" ? metaEnv.PROD : procEnv?.NODE_ENV === "production",
  };
}

/**
 * 解析全局统计总开关：未显式指定时默认跟随构建模式（生产开启、开发关闭防污染数据）
 */
export function resolveAnalyticsEnable(rawEnable: string | undefined, isProd: boolean): boolean {
  const trimmed = rawEnable?.trim().toLowerCase() ?? "";
  if (!trimmed) return isProd;
  if (ENABLED_TOKENS.has(trimmed)) return true;
  if (DISABLED_TOKENS.has(trimmed)) return false;

  throw new Error(`无效的 PUBLIC_ANALYTICS_ENABLE "${rawEnable}"：仅允许 true/false、on/off 或 1/0。`);
}

/**
 * 解析并校验 Microsoft Clarity 项目 ID；传 false/off/0 可单独关闭 Clarity
 */
export function resolveClarityId(rawId?: string | undefined, fallback?: string | undefined): string | null {
  const trimmed = rawId?.trim() ?? "";
  if (DISABLED_TOKENS.has(trimmed.toLowerCase())) return null;

  const candidate = trimmed || fallback?.trim() || "";
  if (!candidate) return null;

  if (!VALID_CLARITY_ID_PATTERN.test(candidate)) {
    throw new Error(`无效的 PUBLIC_CLARITY_ID "${candidate}"：仅允许 4–32 位字母、数字、下划线或连字符。`);
  }
  return candidate;
}

/**
 * 解析并校验 Umami 统计脚本地址（拒绝伪协议与 HTML 注入字符）
 */
export function resolveUmamiScriptUrl(rawUrl?: string | undefined, fallback?: string | undefined): string | null {
  const trimmed = rawUrl?.trim() ?? "";
  if (DISABLED_TOKENS.has(trimmed.toLowerCase())) return null;

  const candidate = trimmed || fallback?.trim() || "";
  if (!candidate) return null;

  if (!VALID_SCRIPT_URL_PATTERN.test(candidate)) {
    throw new Error(`无效的 PUBLIC_UMAMI_SCRIPT_URL "${candidate}"：仅允许 http(s):// 或站内根路径 / 开头的合法地址。`);
  }
  return candidate;
}

/**
 * 解析并校验 Umami 站点 UUID；传 false/off/0 可单独关闭 Umami
 */
export function resolveUmamiWebsiteId(rawId?: string | undefined, fallback?: string | undefined): string | null {
  const trimmed = rawId?.trim() ?? "";
  if (DISABLED_TOKENS.has(trimmed.toLowerCase())) return null;

  const candidate = trimmed || fallback?.trim() || "";
  if (!candidate) return null;

  if (!VALID_UUID_PATTERN.test(candidate)) {
    throw new Error(`无效的 PUBLIC_UMAMI_WEBSITE_ID "${candidate}"：必须为标准 UUID 格式。`);
  }
  return candidate;
}

/**
 * 由 Umami 脚本地址推导同目录 `/api/send` 上报端点（与官方 script.js 规则严格一致）
 */
export function deriveUmamiApiEndpoint(scriptUrl: string): string {
  const withoutQuery = scriptUrl.split("?")[0]?.split("#")[0] ?? scriptUrl;
  const base = withoutQuery.split("/").slice(0, -1).join("/").replace(/\/$/, "");
  return `${base}/api/send`;
}

/**
 * 拼装 Clarity 官方标签脚本完整 URL
 */
export function buildClarityTagUrl(projectId: string, tagBaseUrl: string = DEFAULT_CLARITY_TAG_BASE_URL): string {
  const normalizedBase = tagBaseUrl.endsWith("/") ? tagBaseUrl : `${tagBaseUrl}/`;
  return `${normalizedBase}${encodeURIComponent(projectId)}`;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * 判断当前主机名是否为本地回环地址（用于隔离本地预览与 E2E 测试流量）
 */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOOPBACK_HOSTNAMES.has(normalized) || normalized.endsWith(".localhost");
}

/**
 * 判断当前主机环境下是否应启用统计上报（本地回环默认跳过，测试可通过标记显式开启）
 */
export function shouldRunAnalyticsOnHost(hostname: string, forceLocal = false): boolean {
  if (forceLocal) return true;
  return !isLoopbackHostname(hostname);
}

/**
 * 生成完整双站点统计解析配置
 *
 * Why: 默认读取 `siteConfig.analytics` 保持单一配置源，同时允许在 EdgeOne Pages 等部署平台
 * 通过 `PUBLIC_*` 环境变量零代码提交切换统计实例或关闭预览环境统计。
 */
export function resolveAnalyticsConfig(
  env: AnalyticsEnvInput = readRuntimeAnalyticsEnv(),
  defaults: AnalyticsDefaults | undefined = siteConfig.analytics,
): ResolvedAnalyticsConfig {
  const isProd = Boolean(env.PROD);
  const enable = resolveAnalyticsEnable(env.PUBLIC_ANALYTICS_ENABLE, isProd);
  const clarityId = resolveClarityId(env.PUBLIC_CLARITY_ID, defaults?.clarityId);
  const umamiSrc = resolveUmamiScriptUrl(env.PUBLIC_UMAMI_SCRIPT_URL, defaults?.umami?.src);
  const umamiWebsiteId = resolveUmamiWebsiteId(env.PUBLIC_UMAMI_WEBSITE_ID, defaults?.umami?.websiteId);

  return {
    enable,
    partytownLib: DEFAULT_PARTYTOWN_LIB_PATH,
    clarity: clarityId
      ? {
          enable: true,
          projectId: clarityId,
          tagBaseUrl: DEFAULT_CLARITY_TAG_BASE_URL,
          strategy: "idle",
          postLoadDelayMs: DEFAULT_CLARITY_POST_LOAD_DELAY_MS,
          idleTimeoutMs: DEFAULT_CLARITY_IDLE_TIMEOUT_MS,
        }
      : null,
    umami:
      umamiSrc && umamiWebsiteId
        ? {
            enable: true,
            src: umamiSrc,
            apiEndpoint: deriveUmamiApiEndpoint(umamiSrc),
            websiteId: umamiWebsiteId,
            strategy: "worker",
            performance: true,
          }
        : null,
  };
}

/**
 * 将已解析配置转换为可序列化写入页面供客户端群岛读取的精简载荷
 */
export function toAnalyticsRuntimePayload(config: ResolvedAnalyticsConfig): AnalyticsRuntimePayload {
  return {
    partytownLib: config.partytownLib,
    ...(config.clarity
      ? {
          clarity: {
            projectId: config.clarity.projectId,
            tagUrl: buildClarityTagUrl(config.clarity.projectId, config.clarity.tagBaseUrl),
            postLoadDelayMs: config.clarity.postLoadDelayMs,
            idleTimeoutMs: config.clarity.idleTimeoutMs,
          },
        }
      : {}),
    ...(config.umami
      ? {
          umami: {
            websiteId: config.umami.websiteId,
            apiEndpoint: config.umami.apiEndpoint,
            performance: config.umami.performance,
          },
        }
      : {}),
  };
}

export const analyticsConfig: ResolvedAnalyticsConfig = resolveAnalyticsConfig();
