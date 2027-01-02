import { imageTargets } from "../helpers/image-targets";
import { expect, test } from "../helpers/e2e-fixture";
import sharp from "sharp";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { countExternalImagesInBody, getPublishedPosts } from "../helpers/site-data";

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
  test(
    "图片挂起时展示斜向非线性扫光动画，加载完成/失败后自动收口、透明无底色残留且 CLS === 0",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const publishedWithCover = getPublishedPosts().filter((post) => /^https?:\/\//i.test(post.image));
      const coverWithExternalImgs = publishedWithCover
        .filter((post) => countExternalImagesInBody(post.body).markdown >= 2)
        .toSorted((a, b) => countExternalImagesInBody(a.body).html - countExternalImagesInBody(b.body).html);
      test.skip(coverWithExternalImgs.length === 0, "当前仓库无带外链封面与 ≥ 2 张外链 Markdown 图片的已发布文章");

      const primaryPostHref = await resolvePostHrefFromArchive(page, coverWithExternalImgs[0]!.title);
      const reducedMotionPostHref =
        coverWithExternalImgs.length >= 2
          ? await resolvePostHrefFromArchive(page, coverWithExternalImgs[1]!.title)
          : primaryPostHref;

      const mockImg = await createMockWebp(1200, 900);
      let holdImages = true;
      const heldRoutes: Array<{
        url: string;
        route: Parameters<Parameters<typeof page.route>[1]>[0];
      }> = [];

      await page.route(imageTargets(coverWithExternalImgs.slice(0, 2)), async (route) => {
        if (route.request().resourceType() === "image") {
          if (holdImages) {
            heldRoutes.push({ url: route.request().url(), route });
          } else {
            await route.fulfill({ status: 200, contentType: "image/webp", body: mockImg });
          }
        } else {
          await route.fallback();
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

      await page.goto(primaryPostHref, { waitUntil: "domcontentloaded" });
      const coverLocator = page.locator("#post-cover");
      await expect(coverLocator).toHaveAttribute("data-img-shimmer", "loading");
      await expect(coverLocator).toHaveAttribute("data-img-in-view", "true");

      // 1. 首屏校验封面容器型扫光动画（非线性 cubic-bezier）
      const coverLoadingSnapshot = await page.evaluate(() => {
        const lightSweepAnims = document
          .getAnimations()
          .filter((a) => (a as CSSAnimation).animationName === "img-light-sweep");
        const sweepKeyframes = lightSweepAnims[0]?.effect
          ? (lightSweepAnims[0].effect as KeyframeEffect).getKeyframes()
          : [];
        const hasNonlinearEasing = sweepKeyframes.some((kf) => String(kf.easing ?? "").includes("cubic-bezier"));
        return {
          lightSweepCount: lightSweepAnims.length,
          hasNonlinearEasing,
        };
      });
      expect(coverLoadingSnapshot.lightSweepCount).toBeGreaterThanOrEqual(1);
      expect(coverLoadingSnapshot.hasNonlinearEasing).toBe(true);

      // 2. 滚动至正文第一张图并等待视口观测激活
      const firstProseImgLocator = page.locator(".custom-md img").first();
      await expect(async () => {
        await firstProseImgLocator.evaluate((el) => el.scrollIntoView({ behavior: "instant", block: "center" }));
        await expect(firstProseImgLocator).toHaveAttribute("data-img-state", "loading", { timeout: 1000 });
        await expect(firstProseImgLocator).toHaveAttribute("data-img-in-view", "true", { timeout: 1000 });
      }).toPass({ timeout: 8000 });

      const proseBgSweepCount = await page.evaluate(
        () => document.getAnimations().filter((a) => (a as CSSAnimation).animationName === "img-bg-sweep").length,
      );
      expect(proseBgSweepCount).toBeGreaterThanOrEqual(1);

      // 额外滚入第二张正文图，确保至少有一张非首张正文图进入挂起队列用于模拟 404 断图收口
      const secondProseImgLocator = page.locator(".custom-md img").nth(1);
      const secondProseSrc = await secondProseImgLocator.getAttribute("src");
      const firstProseSrc = await firstProseImgLocator.getAttribute("src");
      await secondProseImgLocator.evaluate((el) => el.scrollIntoView({ behavior: "instant", block: "center" }));
      await page.waitForTimeout(250);

      // 清零程序化滚动阶段的累计值，严格隔离并实证「图片加载/断图收口期 CLS === 0」
      await page.evaluate(() => {
        (window as unknown as { shimmerCls: number }).shimmerCls = 0;
      });

      // 释放挂起图片：第二张正文图模拟 404 断图，其余（含封面与首张正文图）正常加载
      holdImages = false;
      let injectedError = false;
      const queued = heldRoutes.splice(0);
      const secondProseBase = secondProseSrc?.split("?")[0] ?? "";
      const firstProseBase = firstProseSrc?.split("?")[0] ?? "";
      for (const item of queued) {
        const isSecondProseTarget = Boolean(
          secondProseBase && (item.url.split("?")[0] ?? "") === secondProseBase && secondProseBase !== firstProseBase,
        );
        if (isSecondProseTarget && !injectedError) {
          injectedError = true;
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
      await page.goto(reducedMotionPostHref, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(250);
      const reducedAnims = await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => ["img-light-sweep", "img-bg-sweep"].includes((a as CSSAnimation).animationName ?? ""))
            .length,
      );
      expect(reducedAnims).toBe(0);
      holdImages = false;
      for (const item of heldRoutes.splice(0)) {
        await item.route.abort().catch(() => {});
      }
    },
  );

  test(
    "评论加载/失败提示、站内搜索空状态、头图提示、404 页面均已友好中文化",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const samplePost = getPublishedPosts()[0];
      expect(samplePost).toBeDefined();
      const samplePostHref = await resolvePostHrefFromArchive(page, samplePost!.title);

      // 1. 挂起 Twikoo 脚本，实证评论区面向普通用户的加载文案（不再暴露“按需加载/模块”）
      const twikooGate: { release: () => void } = { release: () => {} };
      await page.route("**/twikoo.min.js", async (route) => {
        await new Promise<void>((resolve) => {
          twikooGate.release = resolve;
        });
        await route.abort();
      });

      await page.goto(samplePostHref, { waitUntil: "domcontentloaded" });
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
      await page.goto("/404/", { waitUntil: "load" });
      await expect(page.locator("body")).toContainText("页面未找到");
      await expect(page.locator("body")).not.toContainText("Not found");
    },
  );
});
