import { expect, test } from "../helpers/e2e-fixture";
import {
  createGate,
  createSolidWebp,
  findLargeCosCard,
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
      let targetCoverBase = "";

      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() !== "image") {
          await route.abort();
          return;
        }
        const reqUrl = route.request().url();
        const base = reqUrl.split("?")[0] ?? "";
        if (/thumbnail\/(320|640)x(?:>|%3E)/i.test(reqUrl)) {
          if (trackingClick && base === targetCoverBase) {
            thumbReqsAfterClick.push(reqUrl);
          }
          await route.fulfill({ status: 200, contentType: "image/webp", body: redThumb });
          return;
        }
        if (trackingClick && base === targetCoverBase) {
          detailReqs.push(reqUrl);
          await detailGate.promise;
        }
        await route.fulfill({ status: 200, contentType: "image/webp", body: blueDetail });
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "load" });

      const picked = await findLargeCosCard(page);
      expect(picked).not.toBeNull();
      targetCoverBase = picked!.fullSrc;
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
      const midRgb = await sampleCoverCenterRgb(cdp, midState.rect, 900);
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
      const preLoadRgb = await sampleCoverCenterRgb(cdp, preLoadRect, 900);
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
      const finalRgb = await sampleCoverCenterRgb(cdp, finalRect, 900);
      expect(finalRgb[2]).toBeGreaterThan(180);
      expect(finalRgb[0]).toBeLessThan(80);
      expect(thumbReqsAfterClick).toEqual([]);
      const uniqueDetailReqs = Array.from(new Set(detailReqs));
      expect(uniqueDetailReqs).toHaveLength(1);
      expect(uniqueDetailReqs[0]).toMatch(/thumbnail\/800x(?:>|%3E)/i);
    },
  );

  test(
    "开启缓存首次访问同样零空白，且无缓存返回列表页时归位卡片不闪白、邻近卡片恢复扫光占位",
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
      let targetCoverBase = "";

      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() !== "image") {
          await route.abort();
          return;
        }
        const reqUrl = route.request().url();
        const base = reqUrl.split("?")[0] ?? "";
        if (/thumbnail\/(320|640)x(?:>|%3E)/i.test(reqUrl)) {
          if (holdExitList) {
            await exitListGate.promise;
          }
          await route.fulfill({
            status: 200,
            contentType: "image/webp",
            headers: { "cache-control": "public, max-age=31536000" },
            body: redThumb,
          });
          return;
        }
        if (holdEnterDetail && base === targetCoverBase) {
          await enterDetailGate.promise;
        }
        await route.fulfill({
          status: 200,
          contentType: "image/webp",
          headers: { "cache-control": "public, max-age=31536000" },
          body: blueDetail,
        });
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/", { waitUntil: "load" });

      const picked = await findLargeCosCard(page);
      expect(picked).not.toBeNull();
      targetCoverBase = picked!.fullSrc;
      await waitForCardCoverReady(page, picked!.idx);

      // 1. 正常开启缓存下的首次访问：过渡中即呈现红底桥接而非白洞
      holdEnterDetail = true;
      await page
        .locator("#main-content article[data-vt-post]")
        .nth(picked!.idx)
        .locator('a[href^="/posts/"]')
        .first()
        .click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(80);
      const enterRect = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const enterRgb = await sampleCoverCenterRgb(cdp, enterRect, 900);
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

      // 2. 开启无缓存 + 挂起列表档后执行 goBack()：归位卡片保持蓝色桥接不闪白，邻近未完成卡片正常处于 loading 扫光态
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      holdExitList = true;
      await page.goBack();
      await page.waitForURL(/\/$/);
      await expect
        .poll(
          () =>
            page.evaluate((slug) => {
              const returned = document.querySelector<HTMLElement>(`#main-content article[data-vt-post="${slug}"]`);
              if (!returned || document.documentElement.classList.contains("vt-cover-active")) return false;
              const mainGrid = document.getElementById("main-grid");
              const shellRunning = document
                .getAnimations()
                .some((a) => (a.effect as KeyframeEffect | null)?.target === mainGrid && a.playState === "running");
              if (shellRunning) return false;
              return Array.from(document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]")).some(
                (el) => {
                  if (el.dataset.vtPost === slug) return false;
                  const c = el.querySelector<HTMLElement>("[data-cover-transition]");
                  return Boolean(c && c.dataset.imgShimmer === "loading" && !c.dataset.imgGrace);
                },
              );
            }, picked!.slug),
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
      }, picked!.slug);

      const exitPreLoadRgb = await sampleCoverCenterRgb(cdp, exitState.rect, 900);
      expect(exitState.bridgeReady).toBe(true);
      expect(exitPreLoadRgb[2]).toBeGreaterThan(180);
      expect(exitPreLoadRgb[0]).toBeLessThan(80);

      // 放行列表缩略图后自动清理桥接并切回红色缩略图
      exitListGate.release();
      await expect
        .poll(() =>
          page.evaluate((slug) => {
            const returned = document.querySelector<HTMLElement>(`#main-content article[data-vt-post="${slug}"]`);
            const cover = returned?.querySelector<HTMLElement>("[data-cover-transition]");
            const primary = cover?.querySelector<HTMLImageElement>("img:not([data-vt-cover-bridge])");
            return {
              hasBridge: Boolean(cover?.querySelector("[data-vt-cover-bridge]")),
              complete: Boolean(primary && primary.complete && primary.naturalWidth > 0),
            };
          }, picked!.slug),
        )
        .toEqual({ hasBridge: false, complete: true });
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
        let targetCoverBase = "";

        await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
          if (route.request().resourceType() !== "image") {
            await route.abort();
            return;
          }
          const reqUrl = route.request().url();
          const base = reqUrl.split("?")[0] ?? "";
          if (/thumbnail\/(320|640)x(?:>|%3E)/i.test(reqUrl)) {
            await route.fulfill({ status: 200, contentType: "image/webp", body: redThumb });
            return;
          }
          if (tracking && base === targetCoverBase) {
            detailReqs.push(reqUrl);
          }
          await route.fulfill({ status: 200, contentType: "image/webp", body: blueDetail });
        });

        await page.goto("/", { waitUntil: "load" });
        const picked = await findLargeCosCard(page);
        expect(picked).not.toBeNull();
        targetCoverBase = picked!.fullSrc;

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
    "移动端无缓存进入详情页：单封面共享过渡零空白且高清图到达后自动收口",
    { tag: ["@mobile", "@chromium"] },
    async ({ page, context }) => {
      const redThumb = await createSolidWebp(640, 480, 230, 30, 30);
      const blueDetail = await createSolidWebp(800, 600, 30, 60, 230);

      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

      const detailGate = createGate();
      let holdDetail = false;
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        if (route.request().resourceType() !== "image") {
          await route.abort();
          return;
        }
        const reqUrl = route.request().url();
        if (/thumbnail\/(320|640)x(?:>|%3E)/i.test(reqUrl)) {
          await route.fulfill({ status: 200, contentType: "image/webp", body: redThumb });
          return;
        }
        if (holdDetail) {
          await detailGate.promise;
        }
        await route.fulfill({ status: 200, contentType: "image/webp", body: blueDetail });
      });

      await page.goto("/", { waitUntil: "load" });
      const firstCosCardIdx = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]"));
        return cards.findIndex((c) => Boolean(c.querySelector("[data-cover-transition] img[srcset*='imageMogr2']")));
      });
      expect(firstCosCardIdx).toBeGreaterThanOrEqual(0);
      await waitForCardCoverReady(page, firstCosCardIdx);

      holdDetail = true;
      await page
        .locator("#main-content article[data-vt-post]")
        .nth(firstCosCardIdx)
        .locator('a[href^="/posts/"]')
        .first()
        .click();
      await page.waitForURL("**/posts/**");
      await page.waitForTimeout(80);

      const midRect = await page.evaluate(() => {
        const r = document.getElementById("post-cover")!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const midRgb = await sampleCoverCenterRgb(cdp, midRect, 844);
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
