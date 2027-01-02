import { expect, test } from "../helpers/e2e-fixture";
import sharp from "sharp";
import { findDesktopCardIndexByTitleMorph } from "../helpers/e2e-navigation";
import { escapeRegExp, getExpectedTotalPages } from "../helpers/site-data";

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

test.describe("视图过渡门控与移动端防撞自证回归", () => {
  test(
    "桌面端折行高度差帖跳过标题位图变形、顶端贴顶帖禁飞越 Banner（双向防暂留回归）",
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
      await page.waitForTimeout(250);

      // 1. 动态定位折行高度差帖（列表页与详情页标题折行数不同），支持在首页或第 2 页发现
      let mismatchListPath = "/";
      let mismatchCardIdx = await findDesktopCardIndexByTitleMorph(page, { expectTitleMorph: false });
      if (mismatchCardIdx < 0 && getExpectedTotalPages() >= 2) {
        mismatchListPath = "/2/";
        await page.goto(mismatchListPath, { waitUntil: "load" });
        await page.waitForTimeout(250);
        mismatchCardIdx = await findDesktopCardIndexByTitleMorph(page, { expectTitleMorph: false });
      }

      const recordGroups = async (action: () => Promise<void>) => {
        await page.evaluate(() => {
          const w = window as unknown as Record<string, unknown>;
          const probe = { active: true, groups: new Set<string>() };
          w.guardProbe = probe;
          const tick = () => {
            if (probe.active) {
              for (const anim of document.getAnimations()) {
                const pseudo = (anim.effect as KeyframeEffect | null)?.pseudoElement ?? "";
                const m = pseudo.match(/::view-transition-group\((post-[a-z-]+-hero)\)/);
                if (m?.[1]) probe.groups.add(m[1]);
              }
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        await action();
        await page.waitForTimeout(380);
        return page.evaluate(() => {
          const probe = (window as unknown as Record<string, { active: boolean; groups: Set<string> }>).guardProbe!;
          probe.active = false;
          return Array.from(probe.groups);
        });
      };

      if (mismatchCardIdx >= 0) {
        await page.evaluate((idx) => {
          document.querySelectorAll("#main-content article").item(idx)?.scrollIntoView({
            behavior: "instant",
            block: "center",
          });
        }, mismatchCardIdx);
        await page.waitForTimeout(200);

        const mismatchEnterGroups = await recordGroups(async () => {
          await page
            .locator("#main-content article")
            .nth(mismatchCardIdx)
            .locator('a[href^="/posts/"]')
            .first()
            .click();
          await page.waitForURL("**/posts/**");
        });
        expect(mismatchEnterGroups).toContain("post-cover-hero");
        expect(mismatchEnterGroups).not.toContain("post-title-hero");

        const listUrlPattern = new RegExp(`${escapeRegExp(mismatchListPath)}$`);
        const mismatchExitGroups = await recordGroups(async () => {
          await page.goBack();
          await page.waitForURL(listUrlPattern);
        });
        expect(mismatchExitGroups).toContain("post-cover-hero");
        expect(mismatchExitGroups).not.toContain("post-title-hero");
      }

      if (mismatchListPath !== "/") {
        await page.goto("/", { waitUntil: "load" });
        await page.waitForTimeout(250);
      }

      // 2. 动态选取带封面且标题折行一致的非首尾卡片并滚至视口上方（起点约 80px，高于详情 Banner 底缘）：
      //    进入与退出均应正常触发完整视图过渡（消除同屏行为断层），且壳层同步下展保证零 65vh Banner 闪现与零跨头图暂留
      const highPosCardIdx = await findDesktopCardIndexByTitleMorph(page, {
        expectTitleMorph: true,
        minIndex: 1,
        maxIndexOffsetFromEnd: 1,
      });
      expect(highPosCardIdx).toBeGreaterThanOrEqual(1);

      const cardTopBeforeClick = await page.evaluate((idx) => {
        const card = document.querySelectorAll("#main-content article")[idx];
        if (!card) return -1;
        window.scrollTo({
          top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - 80),
          behavior: "instant",
        });
        return Math.round(card.getBoundingClientRect().top);
      }, highPosCardIdx);
      expect(cardTopBeforeClick).toBeGreaterThanOrEqual(40);
      expect(cardTopBeforeClick).toBeLessThan(150);
      await page.waitForTimeout(250);

      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const probe = {
          active: true,
          groups: new Set<string>(),
          maxBannerBottom: 0,
          minMainGridTop: Number.POSITIVE_INFINITY,
        };
        w.highPosProbe = probe;
        const tick = () => {
          if (probe.active) {
            for (const anim of document.getAnimations()) {
              const pseudo = (anim.effect as KeyframeEffect | null)?.pseudoElement ?? "";
              const m = pseudo.match(/::view-transition-group\((post-[a-z-]+-hero)\)/);
              if (m?.[1]) probe.groups.add(m[1]);
            }
            if (!document.body.classList.contains("is-home")) {
              const banner = document.getElementById("banner-wrapper");
              const grid = document.getElementById("main-grid");
              if (banner) {
                probe.maxBannerBottom = Math.max(
                  probe.maxBannerBottom,
                  Math.round(banner.getBoundingClientRect().bottom),
                );
              }
              if (grid) {
                probe.minMainGridTop = Math.min(probe.minMainGridTop, Math.round(grid.getBoundingClientRect().top));
              }
            }
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      await page.locator("#main-content article").nth(highPosCardIdx).locator('a[href^="/posts/"]').first().click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(380);

      const highPosEnter = await page.evaluate(() => {
        const probe = (
          window as unknown as Record<
            string,
            { active: boolean; groups: Set<string>; maxBannerBottom: number; minMainGridTop: number }
          >
        ).highPosProbe!;
        probe.active = false;
        return {
          groups: Array.from(probe.groups),
          maxBannerBottom: probe.maxBannerBottom,
          minMainGridTop: probe.minMainGridTop,
        };
      });
      expect(highPosEnter.groups).toContain("post-cover-hero");
      expect(highPosEnter.groups).toContain("post-title-hero");
      // 自证 1：绝不闪现 65vh (~585px) 巨型 Banner，全程压在 35vh (315px) 以内
      expect(highPosEnter.maxBannerBottom).toBeLessThanOrEqual(335);
      // 自证 2：#main-grid 从原卡片高位（< 200px）同步下展承接，与 Banner 联动防越界暂留
      expect(highPosEnter.minMainGridTop).toBeLessThan(200);

      const highPosExitGroups = await recordGroups(async () => {
        await page.goBack();
        await page.waitForURL(/\/$/);
      });
      expect(highPosExitGroups).toContain("post-cover-hero");
      expect(highPosExitGroups).toContain("post-title-hero");
    },
  );

  test(
    "移动端首页 ↔ 详情页仅单主视觉封面过渡（防轴序对撞）且退出无残留",
    { tag: ["@mobile", "@chromium"] },
    async ({ page }) => {
      const mockCover = await createMockWebp();
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() === "image") {
          await route.fulfill({ status: 200, contentType: "image/webp", body: mockCover });
        } else {
          await route.abort();
        }
      });

      await page.goto("/", { waitUntil: "load" });
      await page.waitForTimeout(300);

      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const probe = {
          active: true,
          seenGroups: new Set<string>(),
          contentLiftSeen: false,
        };
        w.mobileVtProbe = probe;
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
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      await page.locator('article a[href^="/posts/"]').first().click();
      await page.waitForURL("**/posts/**");
      await expect
        .poll(() => page.evaluate(() => document.documentElement.classList.contains("vt-cover-active")), {
          timeout: 3000,
        })
        .toBe(false);

      const mobileResult = await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).mobileVtProbe as {
          active: boolean;
          seenGroups: Set<string>;
          contentLiftSeen: boolean;
        };
        probe.active = false;
        return {
          seenGroups: Array.from(probe.seenGroups),
          contentLiftSeen: probe.contentLiftSeen,
        };
      });

      expect(mobileResult.seenGroups).toContain("post-cover-hero");
      expect(mobileResult.seenGroups).not.toContain("post-title-hero");
      expect(mobileResult.seenGroups).not.toContain("post-meta-hero");
      expect(mobileResult.contentLiftSeen).toBe(true);

      await page.goBack();
      await page.waitForURL(/\/$/);
      await expect
        .poll(() =>
          page.evaluate(() => ({
            active: document.documentElement.classList.contains("vt-cover-active"),
            vtDir: document.documentElement.dataset.vtDir ?? null,
          })),
        )
        .toEqual({ active: false, vtDir: null });
    },
  );
});
