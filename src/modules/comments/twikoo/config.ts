/**
 * Twikoo 评论供应商配置类型契约
 */
export interface TwikooProviderConfig {
  /** 是否启用 Twikoo 评论 */
  enable: boolean;
  /** Twikoo 前端版本号（支持通过环境变量 `PUBLIC_TWIKOO_VERSION` 覆盖） */
  version: string;
  /** Twikoo 后端服务地址（envId） */
  envId: string;
  /** 可选自定义脚本地址（自托管或私有镜像时覆盖默认 npmmirror CDN，支持 `PUBLIC_TWIKOO_SCRIPT_URL`） */
  customScriptUrl?: string;
  /** 评论界面语言 */
  lang: string;
  /** 视口懒加载预触发边距 */
  lazyRootMargin: string;
}

/**
 * Twikoo 前端默认版本号（未设置 `PUBLIC_TWIKOO_VERSION` 环境变量时的稳定兜底值）
 */
export const DEFAULT_TWIKOO_VERSION = "2.0.20";

/**
 * 支持注入到 Twikoo 配置解析器的构建期环境变量契约
 */
export interface TwikooEnvInput {
  readonly PUBLIC_TWIKOO_VERSION?: string | undefined;
  readonly PUBLIC_TWIKOO_SCRIPT_URL?: string | undefined;
}

const VALID_VERSION_PATTERN = /^[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*$/;
const VALID_SCRIPT_URL_PATTERN = /^(?:https?:\/\/|\/)[^\s"'<>]+$/;

function readRuntimeTwikooEnv(): TwikooEnvInput {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const procEnv = typeof process !== "undefined" ? process.env : undefined;
  return {
    PUBLIC_TWIKOO_VERSION: metaEnv?.PUBLIC_TWIKOO_VERSION ?? procEnv?.PUBLIC_TWIKOO_VERSION,
    PUBLIC_TWIKOO_SCRIPT_URL: metaEnv?.PUBLIC_TWIKOO_SCRIPT_URL ?? procEnv?.PUBLIC_TWIKOO_SCRIPT_URL,
  };
}

/**
 * 解析并校验 Twikoo 前端版本号（拒绝空白、路径穿越及非法 URL 注入字符）
 */
export function resolveTwikooVersion(rawVersion?: string | undefined, fallback = DEFAULT_TWIKOO_VERSION): string {
  const trimmed = rawVersion?.trim() ?? "";
  if (!trimmed) return fallback;

  if (!VALID_VERSION_PATTERN.test(trimmed)) {
    throw new Error(
      `无效的 PUBLIC_TWIKOO_VERSION "${trimmed}"：仅允许标准 SemVer 版本号或 npm dist-tag（如 2.0.20）。`,
    );
  }
  return trimmed;
}

/**
 * 解析并校验自定义 Twikoo 前端脚本 URL（若未配置则返回 undefined）
 */
function resolveCustomScriptUrl(rawUrl?: string | undefined): string | undefined {
  const trimmed = rawUrl?.trim() ?? "";
  if (!trimmed) return undefined;

  if (!VALID_SCRIPT_URL_PATTERN.test(trimmed)) {
    throw new Error(
      `无效的 PUBLIC_TWIKOO_SCRIPT_URL "${trimmed}"：仅允许 http(s):// 或站内根路径 / 开头的合法脚本地址。`,
    );
  }
  return trimmed;
}

/**
 * 根据构建期环境变量生成完整的 Twikoo 前端配置
 *
 * Why: 部署在 EdgeOne Pages 等静态托管平台时，可将 `PUBLIC_TWIKOO_VERSION` 配置为平台环境变量；
 * 日后升级 Twikoo 前端只需在控制台更新变量并重新触发部署，无需修改源码与新增 Git 提交。
 */
export function resolveTwikooConfig(env: TwikooEnvInput = readRuntimeTwikooEnv()): TwikooProviderConfig {
  const customScriptUrl = resolveCustomScriptUrl(env.PUBLIC_TWIKOO_SCRIPT_URL);
  return {
    enable: true,
    version: resolveTwikooVersion(env.PUBLIC_TWIKOO_VERSION),
    envId: "https://twikoo.rainafter.cn",
    ...(customScriptUrl ? { customScriptUrl } : {}),
    lang: "zh-CN",
    lazyRootMargin: "300px",
  };
}

export const twikooConfig: TwikooProviderConfig = resolveTwikooConfig();

/**
 * 根据配置解析最终加载的 Twikoo 前端脚本地址
 */
export function resolveTwikooScriptUrl(config: TwikooProviderConfig = twikooConfig): string {
  const customUrl = resolveCustomScriptUrl(config.customScriptUrl);
  if (customUrl) {
    return customUrl;
  }
  const safeVersion = resolveTwikooVersion(config.version);
  return `https://registry.npmmirror.com/twikoo/${encodeURIComponent(safeVersion)}/files/dist/twikoo.min.js`;
}
