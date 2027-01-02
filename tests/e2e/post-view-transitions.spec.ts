import { expect, test } from "../helpers/e2e-fixture";
import sharp from "sharp";
import { findDesktopCardIndexByTitleMorph } from "../helpers/e2e-navigation";

async function createMockWebp(width = 1280, height = 720): Promise<Buffer> {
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

test.describe("文章多元素共享视图过渡与场景感知主体上抬自证回归", () => {
  test(
    "桌面端首页第一条帖子 ↔ 详情页触发 3 组无穿模共享过渡、同频 30vh 上抬且终点零跳变",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const EXPECTED_ROLES = ["post-cover-hero", "post-title-hero", "post-meta-hero"];

      const mockCover = await createMockWebp();
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() === "image") {
          await route.fulfill({ status: 200, contentType: "image/webp", body: mockCover });
        } else {
          await route.abort();
        }
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "load" });
      await page.waitForFunction(
        () =>
          !document
            .getAnimations()
            .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
      );

      // 动态选取首页顶部可视区内带封面且标题折行一致的卡片（避免首篇标题长短变化导致误报）
      const topCardIdx = await findDesktopCardIndexByTitleMorph(page, {
        expectTitleMorph: true,
        minIndex: 0,
        maxIndexOffsetFromEnd: 0,
      });
      expect(topCardIdx).toBeGreaterThanOrEqual(0);
      const topCard = page.locator("#main-content article").nth(topCardIdx);

      await expect
        .poll(async () =>
          topCard.evaluate((card) => {
            const img = card.querySelector<HTMLImageElement>("[data-cover-transition] img");
            return Boolean(img && img.complete && img.naturalWidth > 0);
          }),
        )
        .toBe(true);

      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const probe = {
          active: false,
          seenGroups: new Set<string>(),
          mainGridTops: [] as number[],
          bannerBottoms: [] as number[],
          bannerImgTops: [] as number[],
          contentLiftSeen: false,
        };
        w.postVtProbe = probe;

        const tick = () => {
          if (probe.active) {
            for (const anim of document.getAnimations()) {
              const effect = anim.effect as KeyframeEffect | null;
              const pseudo = effect?.pseudoElement ?? "";
              const match = pseudo.match(/::view-transition-group\((post-[a-z-]+-hero)\)/);
              if (match?.[1]) probe.seenGroups.add(match[1]);
              if (effect?.target === document.getElementById("content-wrapper")) {
                probe.contentLiftSeen = true;
              }
            }

            const mainGrid = document.getElementById("main-grid");
            const banner = document.getElementById("banner-wrapper");
            const bannerImg = document.querySelector<HTMLImageElement>("#banner img");
            if (mainGrid) probe.mainGridTops.push(Math.round(mainGrid.getBoundingClientRect().top));
            if (banner) probe.bannerBottoms.push(Math.round(banner.getBoundingClientRect().bottom));
            if (bannerImg) {
              probe.bannerImgTops.push(Math.round(bannerImg.getBoundingClientRect().top));
            }
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      // 1. 正向：首页第一条帖子 → 详情页
      await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe!;
        (probe.seenGroups as Set<string>).clear();
        probe.mainGridTops = [];
        probe.bannerBottoms = [];
        probe.bannerImgTops = [];
        probe.contentLiftSeen = false;
        probe.active = true;
      });

      await page.locator("#main-content article").nth(topCardIdx).locator('a[href^="/posts/"]').first().click();
      await page.waitForURL("**/posts/**");
      await expect
        .poll(
          () =>
            page.evaluate(() => ({
              leftover: Array.from(document.querySelectorAll<HTMLElement>("[data-vt-role]")).filter((el) =>
                Boolean(el.style.viewTransitionName),
              ).length,
              active: document.documentElement.classList.contains("vt-cover-active"),
              sync: document.documentElement.classList.contains("vt-cover-shell-sync"),
            })),
          { timeout: 3000 },
        )
        .toEqual({ leftover: 0, active: false, sync: false });

      const forward = await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe as {
          active: boolean;
          seenGroups: Set<string>;
          mainGridTops: number[];
          bannerBottoms: number[];
          bannerImgTops: number[];
          contentLiftSeen: boolean;
        };
        probe.active = false;
        const cover = document.getElementById("post-cover")!;
        const title = document.querySelector<HTMLElement>('#post-container h1[data-vt-role="title"]')!;
        const maxBannerImgTop = probe.bannerImgTops.length > 0 ? Math.max(...probe.bannerImgTops) : 0;
        const minBannerImgTop = probe.bannerImgTops.length > 0 ? Math.min(...probe.bannerImgTops) : 0;
        return {
          seenGroups: Array.from(probe.seenGroups),
          distinctMainGridTopCount: new Set(probe.mainGridTops).size,
          mainGridTravelPx:
            probe.mainGridTops.length > 0 ? Math.max(...probe.mainGridTops) - Math.min(...probe.mainGridTops) : 0,
          distinctBannerBottomCount: new Set(probe.bannerBottoms).size,
          maxBannerImgTop,
          minBannerImgTop,
          contentLiftSeen: probe.contentLiftSeen,
          coverTopAfter: Math.round(cover.getBoundingClientRect().top),
          titleTopAfter: Math.round(title.getBoundingClientRect().top),
        };
      });

      // 自证 1：3 组无穿模核心主体（封面、标题、元数据行）全部触发，无字数逆向穿模组
      for (const roleName of EXPECTED_ROLES) {
        expect(forward.seenGroups).toContain(roleName);
      }
      expect(forward.seenGroups).not.toContain("post-words-hero");
      expect(forward.seenGroups).not.toContain("post-minutes-hero");
      // 自证 2：首页顶部进入详情页时，#main-grid 与 #banner-wrapper 同频平滑上抬（行程 ≥ 150px），且 #banner 背景图绝不下跳露黑边（maxBannerImgTop <= 2）
      expect(forward.distinctMainGridTopCount).toBeGreaterThanOrEqual(3);
      expect(forward.distinctBannerBottomCount).toBeGreaterThanOrEqual(3);
      expect(forward.mainGridTravelPx).toBeGreaterThanOrEqual(150);
      expect(forward.maxBannerImgTop).toBeLessThanOrEqual(2);
      expect(forward.minBannerImgTop).toBeGreaterThanOrEqual(-150);
      expect(forward.contentLiftSeen).toBe(true);

      // 自证 3：稳态后零跳变
      await page.waitForTimeout(150);
      const settledRects = await page.evaluate(() => ({
        coverTop: Math.round(document.getElementById("post-cover")!.getBoundingClientRect().top),
        titleTop: Math.round(
          document.querySelector<HTMLElement>('#post-container h1[data-vt-role="title"]')!.getBoundingClientRect().top,
        ),
      }));
      expect(Math.abs(settledRects.coverTop - forward.coverTopAfter)).toBeLessThanOrEqual(1);
      expect(Math.abs(settledRects.titleTop - forward.titleTopAfter)).toBeLessThanOrEqual(1);

      // 2. 反向：浏览器后退（详情页 → 首页列表）
      await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe!;
        (probe.seenGroups as Set<string>).clear();
        probe.mainGridTops = [];
        probe.bannerImgTops = [];
        probe.active = true;
      });

      await page.goBack();
      await page.waitForURL(/\/$/);
      await page.waitForSelector("article [data-cover-transition]");
      await expect
        .poll(
          () =>
            page.evaluate(() => ({
              leftover: Array.from(document.querySelectorAll<HTMLElement>("[data-vt-role]")).filter((el) =>
                Boolean(el.style.viewTransitionName),
              ).length,
              active: document.documentElement.classList.contains("vt-cover-active"),
              sync: document.documentElement.classList.contains("vt-cover-shell-sync"),
            })),
          { timeout: 3000 },
        )
        .toEqual({ leftover: 0, active: false, sync: false });

      const backward = await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe as {
          active: boolean;
          seenGroups: Set<string>;
          mainGridTops: number[];
          bannerImgTops: number[];
        };
        probe.active = false;
        return {
          seenGroups: Array.from(probe.seenGroups),
          distinctMainGridTopCount: new Set(probe.mainGridTops).size,
          minBannerImgTop: probe.bannerImgTops.length > 0 ? Math.min(...probe.bannerImgTops) : 0,
        };
      });

      expect(backward.seenGroups).toContain("post-cover-hero");
      expect(backward.seenGroups).toContain("post-title-hero");
      expect(backward.seenGroups).toContain("post-meta-hero");
      expect(backward.distinctMainGridTopCount).toBeGreaterThanOrEqual(3);
      // 反向退出自证：#banner 背景图不得向上瞬跳至 -270px，应始终停留在 [-150, 2] 视差区间内
      expect(backward.minBannerImgTop).toBeGreaterThanOrEqual(-150);

      // 3. 无障碍降级：prefers-reduced-motion: reduce 禁用共享元素与上抬动画
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe!;
        (probe.seenGroups as Set<string>).clear();
        probe.contentLiftSeen = false;
        probe.active = true;
      });
      await page.locator("#main-content article").nth(topCardIdx).locator('a[href^="/posts/"]').first().click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(300);

      const reduced = await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).postVtProbe as {
          active: boolean;
          seenGroups: Set<string>;
          contentLiftSeen: boolean;
        };
        probe.active = false;
        return {
          seenCount: probe.seenGroups.size,
          contentLiftSeen: probe.contentLiftSeen,
        };
      });
      expect(reduced.seenCount).toBe(0);
      expect(reduced.contentLiftSeen).toBe(false);
    },
  );

  test(
    "桌面端底部滚动帖子 → 详情页直接紧凑落位，禁止闪现 65vh 高 Banner 或下压主体卡片穿模",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const mockCover = await createMockWebp();
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() === "image") {
          await route.fulfill({ status: 200, contentType: "image/webp", body: mockCover });
        } else {
          await route.abort();
        }
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "load" });
      await page.waitForTimeout(300);

      // 动态选取首页底部带封面且标题折行一致的卡片（滚入居中后 Banner 完全离开视口）
      const bottomCardIdx = await findDesktopCardIndexByTitleMorph(page, {
        expectTitleMorph: true,
        fromBottom: true,
      });
      expect(bottomCardIdx).toBeGreaterThanOrEqual(0);

      await page.evaluate((idx) => {
        document
          .querySelectorAll("#main-content article")
          .item(idx)
          ?.scrollIntoView({ behavior: "instant", block: "center" });
      }, bottomCardIdx);
      await page.waitForTimeout(250);

      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const probe = {
          active: true,
          seenGroups: new Set<string>(),
          postSwapBannerMaxBottom: 0,
          postSwapMainGridMaxTop: 0,
        };
        w.bottomVtProbe = probe;
        const tick = () => {
          if (probe.active) {
            for (const anim of document.getAnimations()) {
              const pseudo = (anim.effect as KeyframeEffect | null)?.pseudoElement ?? "";
              const match = pseudo.match(/::view-transition-group\((post-[a-z-]+-hero)\)/);
              if (match?.[1]) probe.seenGroups.add(match[1]);
            }
            if (!document.body.classList.contains("is-home")) {
              const banner = document.getElementById("banner-wrapper");
              const mainGrid = document.getElementById("main-grid");
              if (banner) {
                probe.postSwapBannerMaxBottom = Math.max(
                  probe.postSwapBannerMaxBottom,
                  Math.round(banner.getBoundingClientRect().bottom),
                );
              }
              if (mainGrid) {
                probe.postSwapMainGridMaxTop = Math.max(
                  probe.postSwapMainGridMaxTop,
                  Math.round(mainGrid.getBoundingClientRect().top),
                );
              }
            }
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      await page.locator("#main-content article").nth(bottomCardIdx).locator('a[href^="/posts/"]').first().click();
      await page.waitForURL("**/posts/**");
      await expect
        .poll(() => page.evaluate(() => document.documentElement.classList.contains("vt-cover-active")), {
          timeout: 3000,
        })
        .toBe(false);

      const result = await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).bottomVtProbe as {
          active: boolean;
          seenGroups: Set<string>;
          postSwapBannerMaxBottom: number;
          postSwapMainGridMaxTop: number;
        };
        probe.active = false;
        return {
          seenGroups: Array.from(probe.seenGroups),
          postSwapBannerMaxBottom: probe.postSwapBannerMaxBottom,
          postSwapMainGridMaxTop: probe.postSwapMainGridMaxTop,
        };
      });

      expect(result.seenGroups).toContain("post-cover-hero");
      expect(result.seenGroups).toContain("post-title-hero");
      expect(result.seenGroups).toContain("post-meta-hero");
      // 关键自证：底部卡片切入详情页后，Banner 不得闪现 65vh (~585px)，主体卡片不得下坠至 527px
      expect(result.postSwapBannerMaxBottom).toBeLessThanOrEqual(340);
      expect(result.postSwapMainGridMaxTop).toBeLessThanOrEqual(290);
    },
  );
});
