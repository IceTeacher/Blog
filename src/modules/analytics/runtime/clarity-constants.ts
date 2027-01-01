/**
 * Microsoft Clarity 客户端常量与标签地址构造函数（零服务端配置依赖）
 *
 * Why: 独立于 `config.ts` 存放，确保按需动态加载 `providers/clarity.ts` 时不会顺带拉入
 * `@config/site` 与构建期校验逻辑。
 */

/** Microsoft Clarity 官方标签脚本基准地址 */
export const DEFAULT_CLARITY_TAG_BASE_URL = "https://www.clarity.ms/tag/";

/**
 * Clarity 在 `window.load` 后的首屏 LCP 稳定缓冲时间（ms）
 *
 * Why: 实机 4× CPU 移动端火焰图显示，若在 `window.load` 后首个空闲片立即注入 74.3 KB `clarity.js`，
 * 其评估长任务（~80ms）与第三方 Cookie 会干扰移动端首屏指标；增加缓冲（首次交互立即唤醒）可避让首屏渲染窗口。
 */
export const DEFAULT_CLARITY_POST_LOAD_DELAY_MS = 2500;

/** Clarity 空闲调度最大等待超时（ms） */
export const DEFAULT_CLARITY_IDLE_TIMEOUT_MS = 3500;

/** 拼装 Clarity 官方标签脚本完整 URL */
export function buildClarityTagUrl(projectId: string, tagBaseUrl: string = DEFAULT_CLARITY_TAG_BASE_URL): string {
  const normalizedBase = tagBaseUrl.endsWith("/") ? tagBaseUrl : `${tagBaseUrl}/`;
  return `${normalizedBase}${encodeURIComponent(projectId)}`;
}
