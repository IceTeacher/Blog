/**
 * Vitest 5 双环境配置：
 * - unit: Node 环境下的纯函数、内容聚合与 Markdown 插件单元测试
 * - browser: 基于 Playwright Chromium 的真实浏览器组件与交互岛测试
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const sharedAlias = {
  "@": path.resolve(rootDir, "src"),
  "@components": path.resolve(rootDir, "src/components"),
  "@config": path.resolve(rootDir, "src/config"),
  "@i18n": path.resolve(rootDir, "src/i18n"),
  "@islands": path.resolve(rootDir, "src/islands"),
  "@layouts": path.resolve(rootDir, "src/layouts"),
  "@modules": path.resolve(rootDir, "src/modules"),
  "@plugins": path.resolve(rootDir, "src/plugins"),
  "@styles": path.resolve(rootDir, "src/styles"),
  "@utils": path.resolve(rootDir, "src/utils"),
};

export default defineConfig({
  resolve: {
    alias: sharedAlias,
  },
  test: {
    ...(process.env.GITHUB_ACTIONS === "true"
      ? {
          reporters: [
            "default",
            ["github-actions", { jobSummary: { enabled: false } }],
            ["json", { outputFile: ".vitest/results.json" }],
          ] as import("vitest/node").InlineConfig["reporters"],
        }
      : {}),
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        extends: true,
        // Why: image-lightbox.ts 通过动态 import("photoswipe") 懒加载，预声明 optimizeDeps 避免冷缓存下 Vite 运行时触发测试重载
        optimizeDeps: {
          include: ["photoswipe"],
        },
        test: {
          name: "browser",
          include: ["tests/browser/**/*.test.ts"],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
