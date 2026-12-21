import { expect, test } from "@playwright/test";
import sharp from "sharp";

const POST_HAITANG = encodeURI("/posts/海棠花开春风徐来/");
const POST_XINLAN = encodeURI("/posts/心兰相随回风入圃/");

async function createMockWebp(width = 1200, height = 900): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 120, g: 150, b: 195 },
    },
  })
    .webp()
    .toBuffer();
}

test.describe("斜向非线性扫光动画与全站中文提示自证回归", () => {
  test("图片挂起时展示斜向非线性扫光动画，加载完成/失败后自动收口、透明无底色残留且 CLS === 0", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "桌面端图片扫光与收口验证");

    const mockImg = await createMockWebp(1200, 900);
    let holdImages = true;
    const heldRoutes: Array<{
      url: string;
      route: Parameters<Parameters<typeof page.route>[1]>[0];
    }> = [];

    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
      if (route.request().resourceType() === "image") {
        if (holdImages) {
          heldRoutes.push({ url: route.request().url(), route });
        } else {
          await route.fulfill({ status: 200, contentType: "image/webp", body: mockImg });
        }
      } else {
        await route.abort();
      }
    });

    await page.addInitScript(() => {
      const w = window as unknown as { shimmerCls: number };
      w.shimmerCls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) w.shimmerCls += shift.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });

    await page.goto(POST_HAITANG, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);

    // 滚动到正文第一张图，触发其可见加载状态
    await page.evaluate(() => {
      document.querySelector(".custom-md img")?.scrollIntoView({ behavior: "instant" });
    });
    await page.waitForTimeout(200);

    const loadingSnapshot = await page.evaluate(() => {
      const cover = document.getElementById("post-cover")!;
      const firstProseImg = document.querySelector<HTMLImageElement>(".custom-md img")!;
      const anims = document.getAnimations();
      const lightSweepAnims = anims.filter((a) => (a as CSSAnimation).animationName === "img-light-sweep");
      const bgSweepAnims = anims.filter((a) => (a as CSSAnimation).animationName === "img-bg-sweep");
      const sweepKeyframes = lightSweepAnims[0]?.effect
        ? (lightSweepAnims[0].effect as KeyframeEffect).getKeyframes()
        : [];
      const hasNonlinearEasing = sweepKeyframes.some((kf) => String(kf.easing ?? "").includes("cubic-bezier"));
      return {
        coverShimmer: cover.dataset.imgShimmer,
        proseState: firstProseImg.dataset.imgState,
        lightSweepCount: lightSweepAnims.length,
        bgSweepCount: bgSweepAnims.length,
        hasNonlinearEasing,
      };
    });

    expect(loadingSnapshot.coverShimmer).toBe("loading");
    expect(loadingSnapshot.proseState).toBe("loading");
    expect(loadingSnapshot.lightSweepCount).toBeGreaterThanOrEqual(1);
    expect(loadingSnapshot.bgSweepCount).toBeGreaterThanOrEqual(1);
    expect(loadingSnapshot.hasNonlinearEasing).toBe(true);

    // 释放挂起图片：其中 1 张模拟 404 断图，其余正常加载
    holdImages = false;
    const queued = heldRoutes.splice(0);
    for (let i = 0; i < queued.length; i++) {
      const item = queued[i]!;
      const isProseErrorTarget = i === queued.length - 1 && queued.length > 1;
      if (isProseErrorTarget) {
        await item.route.fulfill({ status: 404, body: "Not Found" }).catch(() => {});
      } else {
        await item.route.fulfill({ status: 200, contentType: "image/webp", body: mockImg }).catch(() => {});
      }
    }
    await page.waitForTimeout(500);

    const settled = await page.evaluate(() => {
      const cover = document.getElementById("post-cover")!;
      const firstProseImg = document.querySelector<HTMLImageElement>(".custom-md img")!;
      const errorImgs = document.querySelectorAll('img[data-img-state="error"]');
      const coverSweepRunning = document
        .getAnimations()
        .filter(
          (a) =>
            (a as CSSAnimation).animationName === "img-light-sweep" &&
            (a.effect as KeyframeEffect | null)?.target === cover,
        ).length;
      const firstProseCS = getComputedStyle(firstProseImg);
      return {
        coverShimmer: cover.dataset.imgShimmer,
        coverSweepRunning,
        firstProseState: firstProseImg.dataset.imgState,
        firstProseBgImage: firstProseCS.backgroundImage,
        firstProseBgColor: firstProseCS.backgroundColor,
        errorImgCount: errorImgs.length,
        cls: (window as unknown as { shimmerCls: number }).shimmerCls,
      };
    });

    expect(settled.coverShimmer).toBe("loaded");
    expect(settled.coverSweepRunning).toBe(0);
    expect(settled.firstProseState).toBe("loaded");
    // 透明 PNG/SVG 零透底自证：loaded 后背景图像与底色彻底清空
    expect(settled.firstProseBgImage).toBe("none");
    expect(settled.firstProseBgColor).toBe("rgba(0, 0, 0, 0)");
    expect(settled.errorImgCount).toBeGreaterThanOrEqual(1);
    expect(settled.cls).toBe(0);

    // 验证 prefers-reduced-motion: reduce 下禁用扫光动画
    holdImages = true;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(POST_XINLAN, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    const reducedAnims = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => ["img-light-sweep", "img-bg-sweep"].includes((a as CSSAnimation).animationName ?? "")).length,
    );
    expect(reducedAnims).toBe(0);
    holdImages = false;
    for (const item of heldRoutes.splice(0)) {
      await item.route.abort().catch(() => {});
    }
  });

  test("评论加载/失败提示、站内搜索空状态、头图提示、404 页面均已友好中文化", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "桌面端全站中文提示验证");

    // 1. 挂起 Twikoo 脚本，实证评论区面向普通用户的加载文案（不再暴露“按需加载/模块”）
    const twikooGate: { release: () => void } = { release: () => {} };
    await page.route("**/twikoo.min.js", async (route) => {
      await new Promise<void>((resolve) => {
        twikooGate.release = resolve;
      });
      await route.abort();
    });

    await page.goto(POST_HAITANG, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
      document.querySelector("twikoo-comments")?.scrollIntoView({ behavior: "instant" });
    });

    const statusEl = page.locator("[data-twikoo-status]");
    await expect(statusEl).toBeVisible();
    await expect(statusEl).toContainText("正在加载评论");
    await expect(statusEl).not.toContainText("按需");
    await expect(statusEl).not.toContainText("模块");

    // 触发失败态，验证友好中文重试文案
    twikooGate.release();
    const errorEl = page.locator("[data-twikoo-error]");
    await expect(errorEl).toBeVisible();
    await expect(errorEl).toContainText("评论暂时加载失败，请稍后再试。");
    await expect(page.locator("[data-twikoo-retry]")).toHaveText("重新加载");

    // 2. 验证头图署名 tooltip 与导航栏/搜索空状态中文提示
    await expect(page.locator("#banner-credit")).toHaveAttribute("title", "查看头图来源");
    await expect(page.locator("#navbar nav")).toHaveAttribute("aria-label", "主导航");
    await expect(page.locator("#scheme-switch")).toHaveAttribute("aria-label", "切换明暗主题");

    const desktopSearch = page.locator("[data-search-desktop]");
    // 使用全站绝不存在的罕见汉字，避免 Pagefind CJK 单字切分命中常见字母/数字
    await desktopSearch.fill("𪚥𪚥𪚥");
    await expect(page.locator("[data-search-empty]")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("[data-search-empty]")).toContainText("未找到相关内容");

    // 3. 验证 404 页面中文副标题
    await page.goto("/404/", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toContainText("页面未找到");
    await expect(page.locator("body")).not.toContainText("Not found");
  });
});
