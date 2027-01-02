import {
  BANNER_MAX_EXTEND_PX,
  BANNER_MAX_HEIGHT_HOME_PX,
  MAIN_PANEL_OVERLAPS_BANNER_HEIGHT,
  getBannerBaseHeightPx,
  getBannerExtendOffsetPx,
} from "@config/appearance/layout";
import { expect, test } from "../helpers/e2e-fixture";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { getExpectedPageCount, getPublishedPosts } from "../helpers/site-data";

test.describe("左侧固钉与站内平滑过渡回归验证", () => {
  test(
    "桌面端首页与内页左侧固钉精准锁定 16px，窗口缩放无滞后",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      // 1. 1920x1080（复现用户截图分辨率）
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto("/", { waitUntil: "load" });
      // 等待冷启动侧栏 .onload-animation（fade-in-up）收口，避免入场 translateY 被误判为吸顶偏移
      await page.waitForFunction(
        () =>
          !document
            .getAnimations()
            .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
      );

      const home1080 = await page.evaluate(() => {
        const extendPx = Number.parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--banner-height-extend"),
        );
        const sticky = document.getElementById("sidebar-sticky")!;
        const computedTop = Number.parseFloat(getComputedStyle(sticky).top);
        return { extendPx, computedTop };
      });

      expect(home1080.extendPx).toBeGreaterThan(200);
      expect(Math.abs(home1080.computedTop - (16 - home1080.extendPx))).toBeLessThanOrEqual(1);

      // 滚动 0 -> 1200 -> 1800 验证吸顶位置始终为 16px ± 1px
      for (const y of [0, 400, 800, 1200, 1800]) {
        await page.evaluate((pos) => window.scrollTo(0, pos), y);
        await page.waitForTimeout(40);
        const rectInfo = await page.evaluate(() => {
          const profile = document.getElementById("sidebar")!.firstElementChild!;
          const sticky = document.getElementById("sidebar-sticky")!;
          return {
            profileBottom: profile.getBoundingClientRect().bottom,
            stickyTop: sticky.getBoundingClientRect().top,
          };
        });
        if (rectInfo.profileBottom > 0) {
          expect(Math.abs(rectInfo.stickyTop - rectInfo.profileBottom - 16)).toBeLessThanOrEqual(2);
        } else {
          expect(Math.abs(rectInfo.stickyTop - 16)).toBeLessThanOrEqual(1.5);
        }
      }

      // 2. 窗口缩放后立即校验，确保无 700ms transition 滞后漂移
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 1200));
      await page.waitForTimeout(50);
      const afterResizeTop = await page.evaluate(
        () => document.getElementById("sidebar-sticky")!.getBoundingClientRect().top,
      );
      expect(Math.abs(afterResizeTop - 16)).toBeLessThanOrEqual(1.5);

      // 3. 非首页（动态选取正文最长的已发布文章）吸顶校验：滚动超过个人资料卡高度后同样精准吸顶于 16px
      const longestPost = getPublishedPosts().toSorted((a, b) => b.body.length - a.body.length)[0];
      expect(longestPost).toBeDefined();
      const longestPostHref = await resolvePostHrefFromArchive(page, longestPost!.title);
      await page.goto(longestPostHref, { waitUntil: "load" });
      await page.waitForFunction(
        () =>
          !document
            .getAnimations()
            .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
      );
      await page.evaluate(() => window.scrollTo(0, 1200));
      await page.waitForTimeout(50);
      const postStickyTop = await page.evaluate(
        () => document.getElementById("sidebar-sticky")!.getBoundingClientRect().top,
      );
      expect(Math.abs(postStickyTop - 16)).toBeLessThanOrEqual(1.5);
    },
  );

  test(
    "桌面端站内切页 Header 零虚化零跳变、壳层原地保留且 Banner 平滑伸缩",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto("/", { waitUntil: "load" });
      await page.waitForTimeout(400);

      // 记录壳层 DOM 实例引用，并在 rAF 中连续采样 Header 与 Banner 状态
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.testOrigNavbar = document.getElementById("navbar");
        w.testOrigNavbarWrap = document.getElementById("navbar-wrapper");
        w.testOrigBannerWrap = document.getElementById("banner-wrapper");
        w.testOrigMainGrid = document.getElementById("main-grid");

        const probe = {
          active: false,
          navMinOpacity: 1,
          navMaxTopShift: 0,
          vtPseudoCount: 0,
          bannerTops: [] as number[],
          mainGridTops: [] as number[],
        };
        w.testTransitionProbe = probe;

        const tick = () => {
          if (probe.active) {
            const nav = document.getElementById("navbar");
            const navWrap = document.getElementById("navbar-wrapper");
            const bannerWrap = document.getElementById("banner-wrapper");
            const mainGrid = document.getElementById("main-grid");
            if (nav && navWrap) {
              const op = Number(getComputedStyle(nav).opacity) * Number(getComputedStyle(navWrap).opacity);
              probe.navMinOpacity = Math.min(probe.navMinOpacity, op);
              probe.navMaxTopShift = Math.max(
                probe.navMaxTopShift,
                Math.abs(Math.round(nav.getBoundingClientRect().top)),
              );
            }
            if (bannerWrap) probe.bannerTops.push(Math.round(bannerWrap.getBoundingClientRect().top));
            if (mainGrid) probe.mainGridTops.push(Math.round(mainGrid.getBoundingClientRect().top));
            const pseudos = document
              .getAnimations()
              .filter((a) =>
                Boolean((a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith("::view-transition")),
              );
            probe.vtPseudoCount = Math.max(probe.vtPseudoCount, pseudos.length);
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      // A. Home (scrollY=0) -> Archive
      await page.evaluate(() => {
        const probe = (window as unknown as Record<string, Record<string, unknown>>).testTransitionProbe!;
        probe.navMinOpacity = 1;
        probe.navMaxTopShift = 0;
        probe.vtPseudoCount = 0;
        probe.bannerTops = [];
        probe.mainGridTops = [];
        probe.active = true;
      });
      await page.click('nav a[href="/archive/"]');
      await page.waitForURL("**/archive/");
      await page.waitForTimeout(650);

      const hopA = await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        const probe = w.testTransitionProbe as {
          active: boolean;
          navMinOpacity: number;
          navMaxTopShift: number;
          vtPseudoCount: number;
          bannerTops: number[];
          mainGridTops: number[];
        };
        probe.active = false;
        return {
          sameNavbar: document.getElementById("navbar") === w.testOrigNavbar,
          sameNavbarWrap: document.getElementById("navbar-wrapper") === w.testOrigNavbarWrap,
          sameBannerWrap: document.getElementById("banner-wrapper") === w.testOrigBannerWrap,
          sameMainGrid: document.getElementById("main-grid") === w.testOrigMainGrid,
          navMinOpacity: probe.navMinOpacity,
          navMaxTopShift: probe.navMaxTopShift,
          vtPseudoCount: probe.vtPseudoCount,
          distinctBannerTops: new Set(probe.bannerTops).size,
          distinctMainGridTops: new Set(probe.mainGridTops).size,
          isHome: document.body.classList.contains("is-home"),
          title: document.title,
        };
      });

      expect(hopA.sameNavbar).toBe(true);
      expect(hopA.sameNavbarWrap).toBe(true);
      expect(hopA.sameBannerWrap).toBe(true);
      expect(hopA.sameMainGrid).toBe(true);
      expect(hopA.navMinOpacity).toBeGreaterThanOrEqual(0.99);
      expect(hopA.navMaxTopShift).toBeLessThanOrEqual(1);
      expect(hopA.vtPseudoCount).toBe(0);
      // 捕获至少 3 个不同高度帧，证明 Banner 与主栅格在真实平滑伸缩而非单帧瞬跳
      expect(hopA.distinctBannerTops).toBeGreaterThanOrEqual(3);
      expect(hopA.distinctMainGridTops).toBeGreaterThanOrEqual(3);
      expect(hopA.isHome).toBe(false);
      expect(hopA.title).toContain("归档");

      // B. Archive -> Home，再滚落隐藏 Navbar 后点击当前视口内可见的文章卡片（不触发提前回滚）
      await page.click('nav a[href="/"]');
      await page.waitForURL(/\/$/);
      await page.waitForTimeout(600);
      await page.evaluate(() => window.scrollTo(0, 1000));
      await page.waitForTimeout(250);
      await expect(page.locator("#navbar-wrapper")).toHaveClass(/navbar-hidden/);

      const postLinks = page.locator('article a[href^="/posts/"]');
      const targetIdx = Math.min(3, (await postLinks.count()) - 1);
      await postLinks.nth(targetIdx).click();
      await page.waitForURL("**/posts/**");
      await expect
        .poll(
          () => page.evaluate(() => Math.round(document.getElementById("navbar")!.getBoundingClientRect().top) || 0),
          {
            timeout: 3000,
          },
        )
        .toBe(0);

      const postAfterScroll = await page.evaluate(() => {
        const nav = document.getElementById("navbar")!;
        const navWrap = document.getElementById("navbar-wrapper")!;
        return {
          navHidden: navWrap.classList.contains("navbar-hidden"),
          navTop: Math.round(nav.getBoundingClientRect().top) || 0,
          navOpacity: Number(getComputedStyle(nav).opacity),
          hasPostHeading: Boolean(document.querySelector("#post-container h1")),
          hasTwikoo: Boolean(document.querySelector("twikoo-comments")),
        };
      });
      expect(postAfterScroll.navHidden).toBe(false);
      expect(postAfterScroll.navTop).toBe(0);
      expect(postAfterScroll.navOpacity).toBe(1);
      expect(postAfterScroll.hasPostHeading).toBe(true);
      expect(postAfterScroll.hasTwikoo).toBe(true);

      // C. 非 MainGridLayout 页面（404）返回首页回退换页正常
      await page.goto("/404/", { waitUntil: "load" });
      await page.click('a[href="/"]');
      await page.waitForURL(/\/$/);
      await expect(page.locator("#main-content article")).toHaveCount(getExpectedPageCount(1));

      expect(pageErrors).toEqual([]);
    },
  );

  test("prefers-reduced-motion: reduce 下禁用过渡位移动画", { tag: ["@desktop", "@chromium"] }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "load" });
    await page.click('nav a[href="/archive/"]');
    await page.waitForURL("**/archive/");
    const state = await page.evaluate(() => {
      const cw = document.getElementById("content-wrapper")!;
      return {
        animationName: getComputedStyle(cw).animationName,
        opacity: Number(getComputedStyle(cw).opacity),
      };
    });
    expect(state.animationName).toBe("none");
    expect(state.opacity).toBe(1);
  });

  test(
    "模拟 Lighthouse 全页截图拉高视口时 Banner 严格封顶不发生巨幅跳变",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "load" });

      const expected900Extend = getBannerExtendOffsetPx(900);
      const expected900HomeHeight = getBannerBaseHeightPx(900) + expected900Extend;
      const overlapPx = MAIN_PANEL_OVERLAPS_BANNER_HEIGHT * 16;

      const readLayoutMetrics = () =>
        page.evaluate(() => {
          const bannerWrap = document.getElementById("banner-wrapper")!.getBoundingClientRect();
          const bannerInner = document.getElementById("banner")!.getBoundingClientRect();
          const mainGrid = document.getElementById("main-grid")!.getBoundingClientRect();
          const extendPx = Number.parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue("--banner-height-extend"),
          );
          return {
            docHeight: document.documentElement.scrollHeight,
            bannerHeight: bannerWrap.height,
            bannerTop: bannerWrap.top,
            bannerInnerTop: bannerInner.top,
            mainGridTop: mainGrid.top,
            extendPx,
          };
        });

      const before = await readLayoutMetrics();
      expect(before.extendPx).toBe(expected900Extend);
      expect(Math.abs(before.bannerHeight - expected900HomeHeight)).toBeLessThanOrEqual(1);
      expect(Math.abs(before.bannerTop)).toBeLessThanOrEqual(1);
      expect(Math.abs(before.bannerInnerTop)).toBeLessThanOrEqual(1);
      expect(Math.abs(before.mainGridTop - (expected900HomeHeight - overlapPx))).toBeLessThanOrEqual(1);

      // 模拟 Lighthouse FullPageScreenshot 通过 CDP 将视口拉高至整页文档总高
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: Math.max(before.docHeight, 3200),
        deviceScaleFactor: 1,
        mobile: false,
      });

      await expect.poll(async () => (await readLayoutMetrics()).extendPx, { timeout: 3000 }).toBe(BANNER_MAX_EXTEND_PX);

      const expanded = await readLayoutMetrics();
      expect(Math.abs(expanded.bannerHeight - BANNER_MAX_HEIGHT_HOME_PX)).toBeLessThanOrEqual(1);
      expect(Math.abs(expanded.bannerTop)).toBeLessThanOrEqual(1);
      expect(Math.abs(expanded.bannerInnerTop)).toBeLessThanOrEqual(1);
      expect(Math.abs(expanded.mainGridTop - (BANNER_MAX_HEIGHT_HOME_PX - overlapPx))).toBeLessThanOrEqual(1);

      // 恢复常规视口后精确回落至 1440x900 原几何坐标
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await expect.poll(async () => (await readLayoutMetrics()).extendPx, { timeout: 3000 }).toBe(expected900Extend);
      const restored = await readLayoutMetrics();
      expect(Math.abs(restored.bannerHeight - expected900HomeHeight)).toBeLessThanOrEqual(1);
      expect(Math.abs(restored.mainGridTop - (expected900HomeHeight - overlapPx))).toBeLessThanOrEqual(1);
    },
  );
});
