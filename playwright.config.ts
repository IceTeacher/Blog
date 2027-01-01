import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E 配置
 * Why:
 * 1. E2E 始终针对生产构建产物（dist + Pagefind）运行，默认使用独立端口 4322，
 *    避免本地并行开启 `astro dev`（4321）时误复用开发态服务导致草稿数量与 Pagefind 索引失真；
 * 2. 默认开启 Chromium + Firefox 双内核（桌面 + 移动）覆盖 Blink/Gecko 规范差异；
 *    WebKit 在 Ubuntu CI（`CI=true`）或显式设置 `PW_ENABLE_WEBKIT=1`（如 Docker Ubuntu 容器）时自动启用，
 *    避免在缺少 Ubuntu ICU74 动态库的 Arch 宿主机裸跑时误报环境缺失。
 */
const previewPort = process.env.PREVIEW_PORT || "4322";
const previewUrl = `http://127.0.0.1:${previewPort}`;
const enableWebKit = Boolean(process.env.CI) || process.env.PW_ENABLE_WEBKIT === "1";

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
    {
      name: "desktop-firefox",
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-firefox",
      use: {
        ...devices["Desktop Firefox"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      },
    },
    ...(enableWebKit
      ? [
          {
            name: "desktop-webkit",
            use: {
              ...devices["Desktop Safari"],
              viewport: { width: 1440, height: 900 },
            },
          },
          {
            name: "mobile-webkit",
            use: {
              ...devices["iPhone 14"],
              viewport: { width: 390, height: 844 },
            },
          },
        ]
      : []),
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
