import { expect, test } from "../helpers/e2e-fixture";
import {
  createGate,
  createSolidWebp,
  findCosCards,
  installCoverTierRoute,
  sampleCoverCenterRgb,
  waitForCardCoverReady,
} from "../helpers/cover-bridge-e2e";

test.describe("数据万象分档封面视图过渡零空白桥接自证回归", () => {
  test(
    "桌面端 1x 无缓存进入详情页：过渡中与过渡后高清图到达前零空白、命中 800w、零重复缩略图请求、放行后无缝升级高清图",
    { tag: ["@desktop", "@chromium"] },
    async ({ page, context }) => {
      const redThumb = await createSolidWebp(320, 240, 230, 30, 30);
      const blueDetail = await createSolidWebp(800, 600, 30, 60, 230);

      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

      const detailReqs: string[] = [];
      const thumbReqsAfterClick: string[] = [];
      const detailGate = createGate();
      let trackingClick = false;
      const targetBases = new Set<string>();

      await installCoverTierRoute(page, {
        thumbBody: redThumb,
        detailBody: blueDetail,
        getTargetBases: () => targetBases,
        shouldHoldDetail: () => trackingClick,
        detailGate,
        onThumbRequest: (url) => {
          if (trackingClick) thumbReqsAfterClick.push(url);
        },
        onDetailRequest: (url) => {
          if (trackingClick) detailReqs.push(url);
        },
      });

      const viewport = { width: 1440, height: 900 };
      await page.setViewportSize(viewport);
      await page.goto("/", { waitUntil: "load" });

      const [picked] = await findCosCards(page, 1280);
      expect(picked).toBeDefined();
      targetBases.add(picked!.fullSrc);
      // 重新触发目标卡片以纯色红图渲染，避免首屏加载早于 targetBases 锁定导致颜色混用
      await page.reload({ waitUntil: "load" });
      await waitForCardCoverReady(page, picked!.idx);

      trackingClick = true;
      await page
        .locator("#main-content article[data-vt-post]")
        .nth(picked!.idx)
        .locator('a[href^="/posts/"]')
        .first()
        .click();
      await page.waitForURL("**/posts/**");

      // 1. 过渡中（+80ms，高清图仍被闸门挂起）：封面区必须为源图红色（非空白白底），桥接节点已解码
      await page.waitForTimeout(80);
      const midState = await page.evaluate(() => {
        const cover = document.getElementById("post-cover")!;
        const r = cover.getBoundingClientRect();
        const bridge = cover.querySelector<HTMLImageElement>('[data-vt-cover-bridge="true"]');
        const primary = cover.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
        return {
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          vtCoverReady: document.documentElement.dataset.vtCoverReady ?? null,
          bridgeReady: Boolean(bridge && bridge.complete && bridge.naturalWidth > 0),
          primaryUpgrading: primary?.dataset.vtCoverUpgrading ?? null,
        };
      });
      const midRgb = await sampleCoverCenterRgb(cdp, midState.rect, viewport);
      expect(midState.vtCoverReady).toBe("true");
      expect(midState.bridgeReady).toBe(true);
      expect(midState.primaryUpgrading).toBe("true");
      expect(midRgb[0]).toBeGreaterThan(180);
      expect(midRgb[2]).toBeLessThan(80);

      // 2. 等待视图过渡彻底结束后、高清图仍未到达前：仍保持连续红色底图，零闪白
      await expect
        .poll(() => page.evaluate(() => document.documentElement.classList.contains("vt-cover-active")), {
          timeout: 3000,
        })
        .toBe(false);
      const preLoadRect = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const preLoadRgb = await sampleCoverCenterRgb(cdp, preLoadRect, viewport);
      expect(preLoadRgb[0]).toBeGreaterThan(180);
      expect(preLoadRgb[2]).toBeLessThan(80);

      // 3. 放行高清图后：像素切换为蓝色高清图，桥接节点归零，且 1x 桌面端精准命中 800w、0 次缩略图重拉
      detailGate.release();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const cover = document.getElementById("post-cover");
            const bridge = cover?.querySelector("[data-vt-cover-bridge]");
            const primary = cover?.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
            return {
              hasBridge: Boolean(bridge),
              upgrading: primary?.dataset.vtCoverUpgrading ?? null,
              complete: Boolean(primary && primary.complete && primary.naturalWidth > 0),
            };
          }),
        )
        .toEqual({ hasBridge: false, upgrading: null, complete: true });

      const finalRect = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const finalRgb = await sampleCoverCenterRgb(cdp, finalRect, viewport);
      expect(finalRgb[2]).toBeGreaterThan(180);
      expect(finalRgb[0]).toBeLessThan(80);
      expect(thumbReqsAfterClick).toEqual([]);
      const uniqueDetailReqs = Array.from(new Set(detailReqs));
      expect(uniqueDetailReqs).toHaveLength(1);
      expect(uniqueDetailReqs[0]).toMatch(/thumbnail\/800x(?:>|%3E)/i);
    },
  );

  test(
    "开启缓存首次访问零空白，且无缓存返回列表页时归位卡片不闪白、已加载可见邻近卡片超时恢复扫光并最终就绪",
    { tag: ["@desktop", "@chromium"] },
    async ({ page, context }) => {
      const redThumb = await createSolidWebp(320, 240, 230, 30, 30);
      const blueDetail = await createSolidWebp(800, 600, 30, 60, 230);

      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });

      const enterDetailGate = createGate();
      const exitListGate = createGate();
      let holdEnterDetail = false;
      let holdExitList = false;
      const targetBases = new Set<string>();
      let primaryBase = "";

      await installCoverTierRoute(page, {
        thumbBody: redThumb,
        detailBody: blueDetail,
        getTargetBases: () => targetBases,
        shouldHoldThumb: () => holdExitList,
        thumbGate: exitListGate,
        shouldHoldDetail: (base) => holdEnterDetail && base === primaryBase,
        detailGate: enterDetailGate,
        cacheHeaders: { "cache-control": "public, max-age=31536000" },
      });

      const viewport = { width: 1440, height: 900 };
      await page.setViewportSize(viewport);
      await page.goto("/", { waitUntil: "load" });

      const cosCards = await findCosCards(page, 1280);
      expect(cosCards.length).toBeGreaterThanOrEqual(2);
      const picked = cosCards[0]!;
      const lockedSibling = cosCards[1]!;
      primaryBase = picked.fullSrc;
      targetBases.add(picked.fullSrc);
      targetBases.add(lockedSibling.fullSrc);

      await page.reload({ waitUntil: "load" });
      await waitForCardCoverReady(page, lockedSibling.idx);
      await waitForCardCoverReady(page, picked.idx);

      // 1. 正常开启缓存下的首次访问：过渡中即呈现红底桥接而非白洞
      holdEnterDetail = true;
      await page
        .locator("#main-content article[data-vt-post]")
        .nth(picked.idx)
        .locator('a[href^="/posts/"]')
        .first()
        .click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(80);
      const enterRect = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const enterRgb = await sampleCoverCenterRgb(cdp, enterRect, viewport);
      expect(enterRgb[0]).toBeGreaterThan(180);
      expect(enterRgb[2]).toBeLessThan(80);

      // 放行并等待详情高清蓝图完成升级
      enterDetailGate.release();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const cover = document.getElementById("post-cover");
            const primary = cover?.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
            return Boolean(
              primary &&
              primary.complete &&
              primary.naturalWidth > 0 &&
              !cover?.querySelector("[data-vt-cover-bridge]"),
            );
          }),
        )
        .toBe(true);

      // 2. 开启无缓存 + 挂起目标与锁定的可见邻近卡片后执行 goBack()
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      holdExitList = true;
      await page.goBack();
      await page.waitForURL(/\/$/);
      await expect
        .poll(
          () =>
            page.evaluate(
              ({ slug, siblingSlug }) => {
                const returned = document.querySelector<HTMLElement>(`#main-content article[data-vt-post="${slug}"]`);
                const sibling = document.querySelector<HTMLElement>(
                  `#main-content article[data-vt-post="${siblingSlug}"] [data-cover-transition]`,
                );
                if (!returned || !sibling || document.documentElement.classList.contains("vt-cover-active")) {
                  return false;
                }
                const mainGrid = document.getElementById("main-grid");
                const shellRunning = document
                  .getAnimations()
                  .some((a) => (a.effect as KeyframeEffect | null)?.target === mainGrid && a.playState === "running");
                if (shellRunning) return false;
                // 精准断言：进入前已加载的可见邻近卡片在 80ms 宽限期结束后恢复为 loading 扫光态
                return sibling.dataset.imgShimmer === "loading" && !sibling.dataset.imgGrace;
              },
              { slug: picked.slug, siblingSlug: lockedSibling.slug },
            ),
          { timeout: 5000 },
        )
        .toBe(true);

      const exitState = await page.evaluate((slug) => {
        const returned = document.querySelector<HTMLElement>(`#main-content article[data-vt-post="${slug}"]`)!;
        const cover = returned.querySelector<HTMLElement>("[data-cover-transition]")!;
        const r = cover.getBoundingClientRect();
        const bridge = cover.querySelector<HTMLImageElement>('[data-vt-cover-bridge="true"]');
        return {
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          bridgeReady: Boolean(bridge && bridge.complete && bridge.naturalWidth > 0),
        };
      }, picked.slug);

      const exitPreLoadRgb = await sampleCoverCenterRgb(cdp, exitState.rect, viewport);
      expect(exitState.bridgeReady).toBe(true);
      expect(exitPreLoadRgb[2]).toBeGreaterThan(180);
      expect(exitPreLoadRgb[0]).toBeLessThan(80);

      // 放行列表缩略图后，归位卡片清理桥接且锁定邻近卡片恢复 loaded
      exitListGate.release();
      await expect
        .poll(() =>
          page.evaluate(
            ({ slug, siblingSlug }) => {
              const returnedCover = document.querySelector<HTMLElement>(
                `#main-content article[data-vt-post="${slug}"] [data-cover-transition]`,
              );
              const primary = returnedCover?.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
              const siblingCover = document.querySelector<HTMLElement>(
                `#main-content article[data-vt-post="${siblingSlug}"] [data-cover-transition]`,
              );
              return {
                hasBridge: Boolean(returnedCover?.querySelector("[data-vt-cover-bridge]")),
                complete: Boolean(primary && primary.complete && primary.naturalWidth > 0),
                siblingShimmer: siblingCover?.dataset.imgShimmer ?? null,
              };
            },
            { slug: picked.slug, siblingSlug: lockedSibling.slug },
          ),
        )
        .toEqual({ hasBridge: false, complete: true, siblingShimmer: "loaded" });
    },
  );

  test(
    "桌面端 2x Retina 仍命中 1280w 高清档位，确保高分屏画质不降级",
    { tag: ["@desktop", "@chromium"] },
    async ({ browser, baseURL }) => {
      const redThumb = await createSolidWebp(640, 480, 230, 30, 30);
      const blueDetail = await createSolidWebp(1280, 960, 30, 60, 230);

      const hiDpiContext = await browser.newContext({
        baseURL,
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      try {
        const page = await hiDpiContext.newPage();
        const detailReqs: string[] = [];
        let tracking = false;
        const targetBases = new Set<string>();

        await installCoverTierRoute(page, {
          thumbBody: redThumb,
          detailBody: blueDetail,
          getTargetBases: () => targetBases,
          onDetailRequest: (url) => {
            if (tracking) detailReqs.push(url);
          },
        });

        await page.goto("/", { waitUntil: "load" });
        const [picked] = await findCosCards(page, 1280);
        expect(picked).toBeDefined();
        targetBases.add(picked!.fullSrc);

        const card = page.locator("#main-content article[data-vt-post]").nth(picked!.idx);
        await card.scrollIntoViewIfNeeded();
        tracking = true;
        await card.locator('a[href^="/posts/"]').first().click();
        await page.waitForURL("**/posts/**");

        await expect.poll(() => new Set(detailReqs).size).toBe(1);
        expect(Array.from(new Set(detailReqs))[0]).toMatch(/thumbnail\/1280x(?:>|%3E)/i);
      } finally {
        await hiDpiContext.close();
      }
    },
  );

  test(
    "移动端无缓存进入详情页：DPR 换算像素采样验证单封面共享过渡零空白且高清图到达后自动收口",
    { tag: ["@mobile", "@chromium"] },
    async ({ page, context }) => {
      const redThumb = await createSolidWebp(640, 480, 230, 30, 30);
      const blueDetail = await createSolidWebp(800, 600, 30, 60, 230);

      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

      const detailGate = createGate();
      let holdDetail = false;
      const targetBases = new Set<string>();

      await installCoverTierRoute(page, {
        thumbBody: redThumb,
        detailBody: blueDetail,
        getTargetBases: () => targetBases,
        shouldHoldDetail: () => holdDetail,
        detailGate,
      });

      await page.goto("/", { waitUntil: "load" });
      const [picked] = await findCosCards(page);
      expect(picked).toBeDefined();
      targetBases.add(picked!.fullSrc);
      await page.reload({ waitUntil: "load" });
      await waitForCardCoverReady(page, picked!.idx);

      holdDetail = true;
      await page
        .locator("#main-content article[data-vt-post]")
        .nth(picked!.idx)
        .locator('a[href^="/posts/"]')
        .first()
        .click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(80);

      const { rect: midRect, viewport } = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return {
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          viewport: { width: window.innerWidth, height: window.innerHeight },
        };
      });
      const midRgb = await sampleCoverCenterRgb(cdp, midRect, viewport);
      expect(midRgb[0]).toBeGreaterThan(180);
      expect(midRgb[2]).toBeLessThan(80);

      detailGate.release();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const cover = document.getElementById("post-cover");
            const primary = cover?.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
            return Boolean(
              primary &&
              primary.complete &&
              primary.naturalWidth > 0 &&
              !cover?.querySelector("[data-vt-cover-bridge]"),
            );
          }),
        )
        .toBe(true);
    },
  );
});
