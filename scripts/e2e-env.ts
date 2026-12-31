/**
 * Playwright E2E 确定性统计环境单一数据源与产物一致性守卫
 *
 * Why:
 * 1. 源码不内置生产统计 ID；此前虚构统计变量仅写在 `.github/workflows/ci.yml`，导致本地执行
 *    `pnpm run build && pnpm run test:e2e` 时统计分支静默跳过形成“本地假绿、CI 才红”；
 * 2. 本模块将 E2E 确定性变量收敛为唯一来源，并在启动 Playwright 前强制核对 `dist/index.html`
 *    已由同一套统计变量构建产出，彻底消除本地与 CI 的环境分叉。
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface E2eAnalyticsEnv {
  readonly PUBLIC_ANALYTICS_ENABLE: string;
  readonly PUBLIC_CLARITY_ID: string;
  readonly PUBLIC_UMAMI_SCRIPT_URL: string;
  readonly PUBLIC_UMAMI_WEBSITE_ID: string;
}

/**
 * 本地与 CI 共享的确定性 E2E 虚构统计变量（严禁填写真实生产 ID）
 */
export const E2E_ANALYTICS_ENV: E2eAnalyticsEnv = {
  PUBLIC_ANALYTICS_ENABLE: "true",
  PUBLIC_CLARITY_ID: "e2e_clarity_test",
  PUBLIC_UMAMI_SCRIPT_URL: "https://umami.e2e.invalid/script.js",
  PUBLIC_UMAMI_WEBSITE_ID: "11111111-2222-4333-8444-555555555555",
};

/**
 * 合并父进程环境与 E2E 确定性统计变量（默认强制覆盖以隔离本地 `.env.local` 漂移）
 */
export function buildE2eChildEnv(parentEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...parentEnv,
    PUBLIC_ANALYTICS_ENABLE: parentEnv.PUBLIC_ANALYTICS_ENABLE?.trim() || E2E_ANALYTICS_ENV.PUBLIC_ANALYTICS_ENABLE,
    PUBLIC_CLARITY_ID: parentEnv.PUBLIC_CLARITY_ID?.trim() || E2E_ANALYTICS_ENV.PUBLIC_CLARITY_ID,
    PUBLIC_UMAMI_SCRIPT_URL: parentEnv.PUBLIC_UMAMI_SCRIPT_URL?.trim() || E2E_ANALYTICS_ENV.PUBLIC_UMAMI_SCRIPT_URL,
    PUBLIC_UMAMI_WEBSITE_ID: parentEnv.PUBLIC_UMAMI_WEBSITE_ID?.trim() || E2E_ANALYTICS_ENV.PUBLIC_UMAMI_WEBSITE_ID,
  };
}

/**
 * 校验 `dist/` 产物是否已包含 Pagefind 索引及与当前 E2E 变量一致的统计运行时载荷
 *
 * Why: 若开发者仅运行了无统计变量的 `pnpm run build` 就执行 `pnpm run test:e2e`，
 * 必须立即 fail-fast 报错提示改跑 `pnpm run build:e2e`，杜绝跳过统计链路或断言旧产物。
 */
export function assertDistMatchesE2eAnalytics(distDir: string, expectedEnv: E2eAnalyticsEnv = E2E_ANALYTICS_ENV): void {
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!existsSync(indexHtmlPath)) {
    throw new Error("未检测到 dist/index.html，请先运行 `pnpm run build:e2e` 生成带 E2E 统计配置的构建产物。");
  }

  const pagefindEntryPath = path.join(distDir, "pagefind", "pagefind-entry.json");
  if (!existsSync(pagefindEntryPath)) {
    throw new Error("未检测到 dist/pagefind/pagefind-entry.json，请先运行 `pnpm run build:e2e` 生成完整静态索引。");
  }

  const html = readFileSync(indexHtmlPath, "utf8");
  const missingMarkers: string[] = [];

  if (!html.includes('id="analytics-runtime-config"')) {
    missingMarkers.push('id="analytics-runtime-config"');
  }
  if (!html.includes('data-analytics-umami="true"')) {
    missingMarkers.push('data-analytics-umami="true"');
  }
  if (!html.includes('data-analytics-clarity="true"')) {
    missingMarkers.push('data-analytics-clarity="true"');
  }
  if (!html.includes(expectedEnv.PUBLIC_CLARITY_ID)) {
    missingMarkers.push(`PUBLIC_CLARITY_ID=${expectedEnv.PUBLIC_CLARITY_ID}`);
  }
  if (!html.includes(expectedEnv.PUBLIC_UMAMI_WEBSITE_ID)) {
    missingMarkers.push(`PUBLIC_UMAMI_WEBSITE_ID=${expectedEnv.PUBLIC_UMAMI_WEBSITE_ID}`);
  }

  if (missingMarkers.length > 0) {
    throw new Error(
      `当前 dist/index.html 未匹配 E2E 确定性统计构建环境（缺少：${missingMarkers.join("、")}）。` +
        "这通常是因为直接执行了无统计变量的 `pnpm run build`；请改用 `pnpm run build:e2e` 重新构建后再运行 `pnpm run test:e2e`。",
    );
  }
}
