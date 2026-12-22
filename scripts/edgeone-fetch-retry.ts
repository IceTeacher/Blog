/**
 * 通过 `node --import ./scripts/edgeone-fetch-retry.ts` 预加载的 EdgeOne API 522 逐请求重试钩子
 *
 * Why: edgeone CLI 仅做网络级异常重试，不重试 HTTP 522；通过标准 `--import` 预加载可零侵入地
 * 为 `pages-api.cloud.tencent.com/v1` 与 `pages-api.edgeone.ai/v1` 补齐 522 自动退避重试，
 * 避免单次部署中多次串行 API 调用因偶发 522 被误报为 `Invalid EDGEONE_PAGES_API_TOKEN`。
 */
import { createEdgeoneRetryFetch } from "./edgeone.ts";

const INSTALLED_KEY = Symbol.for("rainafter.edgeoneFetchRetryInstalled");
const globalRecord = globalThis as Record<PropertyKey, unknown>;

if (!globalRecord[INSTALLED_KEY] && typeof globalThis.fetch === "function") {
  globalRecord[INSTALLED_KEY] = true;
  globalThis.fetch = createEdgeoneRetryFetch(globalThis.fetch, {
    onRetry: ({ url, action, status, attempt, maxRetries, delayMs, logUuid }) => {
      const actionText = action ? ` (${action})` : "";
      const uuidText = logUuid ? `，eo-log-uuid=${logUuid}` : "";
      console.error(
        `[edgeone-retry] ${url}${actionText} -> HTTP ${status}（第 ${attempt}/${maxRetries} 次重试，${delayMs}ms 后继续${uuidText}）`,
      );
    },
  });
}
