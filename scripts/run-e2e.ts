import { prune } from "../tests/helpers/media-cache.ts";
/**
 * 本地与 CI 同构的 E2E 构建与测试入口脚本
 *
 * 用法：
 * - `node scripts/run-e2e.ts build`：以确定性 E2E 统计变量构建 `dist/` + Pagefind 并自检产物；
 * - `node scripts/run-e2e.ts test [playwright args...]`：先校验 `dist/` 与 E2E 变量一致，再运行 Playwright。
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertDistMatchesE2eAnalytics, buildE2eChildEnv, E2E_ANALYTICS_ENV } from "./e2e-env.ts";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const distDir = path.join(rootDir, "dist");
const pnpmBin = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

const [mode, ...passthroughArgs] = process.argv.slice(2);
const childEnv = buildE2eChildEnv(process.env);
const expectedEnv = {
  PUBLIC_ANALYTICS_ENABLE: childEnv.PUBLIC_ANALYTICS_ENABLE ?? E2E_ANALYTICS_ENV.PUBLIC_ANALYTICS_ENABLE,
  PUBLIC_UMAMI_SCRIPT_URL: childEnv.PUBLIC_UMAMI_SCRIPT_URL ?? E2E_ANALYTICS_ENV.PUBLIC_UMAMI_SCRIPT_URL,
  PUBLIC_UMAMI_WEBSITE_ID: childEnv.PUBLIC_UMAMI_WEBSITE_ID ?? E2E_ANALYTICS_ENV.PUBLIC_UMAMI_WEBSITE_ID,
};

function runOrExit(args: string[]): void {
  const result = spawnSync(pnpmBin, args, {
    cwd: rootDir,
    stdio: "inherit",
    env: childEnv,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (mode === "build") {
  // Why: 仅清理 Content Layer 数据缓存（保留 Sharp 图片优化缓存），避免改动 Remark/Rehype 插件后复用陈旧编译 HTML
  fs.rmSync(path.join(rootDir, "node_modules/.astro/data-store.json"), { force: true });
  runOrExit(["run", "build"]);
  assertDistMatchesE2eAnalytics(distDir, expectedEnv);
  console.log("[e2e:build] 已产出与 CI 同构的 E2E 静态站点及 Pagefind 索引（统计配置自检通过）。");
} else if (mode === "test") {
  assertDistMatchesE2eAnalytics(distDir, expectedEnv);
  prune();
  runOrExit(["exec", "playwright", "test", ...passthroughArgs]);
} else {
  console.error("用法：node scripts/run-e2e.ts <build|test> [playwright args...]");
  process.exit(1);
}
