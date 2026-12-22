/**
 * 双站点统计子系统（Microsoft Clarity + Umami）对外契约
 *
 * Why: 与 `src/modules/comments/` 保持对称分层，将统计配置、环境变量校验、
 * Worker 调度策略与 Web Vitals 采集收敛于独立模块，避免第三方脚本侵入布局层。
 */

/**
 * 构建期注入到统计配置解析器的环境变量输入契约
 */
export interface AnalyticsEnvInput {
  readonly PUBLIC_ANALYTICS_ENABLE?: string | undefined;
  readonly PUBLIC_CLARITY_ID?: string | undefined;
  readonly PUBLIC_UMAMI_SCRIPT_URL?: string | undefined;
  readonly PUBLIC_UMAMI_WEBSITE_ID?: string | undefined;
  readonly PROD?: boolean | undefined;
}

/**
 * 站点默认统计配置源（对应 `siteConfig.analytics`）
 */
export interface AnalyticsDefaults {
  readonly clarityId?: string | undefined;
  readonly umami?: {
    readonly src: string;
    readonly websiteId: string;
  };
}

/**
 * Microsoft Clarity 运行配置（采用 Post-Load 空闲分片策略，规避 Partytown 同步 XHR 风暴）
 */
export interface ClarityProviderConfig {
  readonly enable: boolean;
  readonly projectId: string;
  readonly tagBaseUrl: string;
  readonly strategy: "idle";
  readonly postLoadDelayMs: number;
  readonly idleTimeoutMs: number;
}

/**
 * Umami 运行配置（运行在 Partytown Web Worker 中，Web Vitals 由主线程被动采集补齐）
 */
export interface UmamiProviderConfig {
  readonly enable: boolean;
  readonly src: string;
  readonly apiEndpoint: string;
  readonly websiteId: string;
  readonly strategy: "worker";
  readonly performance: boolean;
}

/**
 * 解析后的完整双站点统计运行时配置
 */
export interface ResolvedAnalyticsConfig {
  readonly enable: boolean;
  readonly partytownLib: string;
  readonly clarity: ClarityProviderConfig | null;
  readonly umami: UmamiProviderConfig | null;
}

/**
 * 序列化写入 `<head>` 配置载体供客户端模块读取的最小载荷
 */
export interface AnalyticsRuntimePayload {
  readonly partytownLib: string;
  readonly clarity?: {
    readonly projectId: string;
    readonly tagUrl: string;
    readonly postLoadDelayMs: number;
    readonly idleTimeoutMs: number;
  };
  readonly umami?: {
    readonly websiteId: string;
    readonly apiEndpoint: string;
    readonly performance: boolean;
  };
}
