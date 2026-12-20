import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E 配置
 * Why: E2E 始终针对生产构建产物（dist + Pagefind）运行，默认使用独立端口 4322，
 * 避免本地并行开启 `astro dev`（4321）时误复用开发态服务导致草稿数量与 Pagefind 索引失真。
 */
const previewPort = process.env.PREVIEW_PORT || "4322";
const previewUrl = `http://127.0.0.1:${previewPort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"]],
  use: {
    baseURL: previewUrl,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: "node scripts/serve-dist.ts",
    env: {
      ...process.env,
      PREVIEW_PORT: previewPort,
    },
    url: previewUrl,
    reuseExistingServer: !process.env.CI && Boolean(process.env.PREVIEW_PORT),
    timeout: 15_000,
  },
});
