import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E 配置
 * Why:
 * 1. E2E 始终针对生产构建产物（dist + Pagefind）运行，默认使用独立端口 4322，
 *    避免本地并行开启 `astro dev`（4321）时误复用开发态服务导致草稿数量与 Pagefind 索引失真；
 * 2. 本地与 CI 均在 BrowserBox 内执行全部六个项目。
 */
const previewPort = process.env.PREVIEW_PORT || "4322";
const previewUrl = `http://127.0.0.1:${previewPort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["./scripts/e2e-report.ts"]],
  use: {
    baseURL: previewUrl,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      grepInvert: /@mobile\b/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-chromium",
      grepInvert: /@desktop\b/,
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: "desktop-firefox",
      grepInvert: /@mobile|@chromium\b/,
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-firefox",
      grepInvert: /@desktop|@chromium\b/,
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },

    {
      name: "desktop-webkit",
      grepInvert: /@mobile|@chromium\b/,
      use: {
        ...devices["Desktop Safari"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-webkit",
      grepInvert: /@desktop|@chromium\b/,
      use: {
        ...devices["iPhone 14"],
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
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
