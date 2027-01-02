import { imageTargets } from "../helpers/image-targets";
import { expect, test, type Page } from "../helpers/e2e-fixture";
import sharp from "sharp";
import { clickPostFromArchive, resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { countExternalImagesInBody, findPublishedPostByBody, getPublishedPosts } from "../helpers/site-data";

/**
 * 模拟 twikoo@2.0.20 运行时样式挂载行为的本地测试桩：
 * 1. 仅在脚本顶层首次执行时注入无层级的 `<style data-twikoo="">`（包含 textarea min-height: 66px 等默认样式）；
 * 2. `window.twikoo.init()` 仅挂载评论区 DOM，不再重复注入 `<style data-twikoo="">`。
 */
const MOCK_TWIKOO_SCRIPT = `
(() => {
  const style = document.createElement("style");
  style.setAttribute("data-twikoo", "");
  style.textContent = [
    ".twikoo .tk-icon { line-height: 1; display: inline-block; }",
    ".twikoo .tk-icon svg { vertical-align: -0.125em; fill: currentColor; height: 1em; width: 1em; }",
    ".twikoo .OwO-logo svg { height: 20px; width: 20px; }",
    ".twikoo .tk-avatar { width: 40px; height: 40px; }",
    ".twikoo .tk-meta-input { display: flex; gap: 0.5rem; }",
    ".twikoo .tk-input textarea { min-height: 66px; width: 100%; }",
    ".twikoo .tk-row { display: flex; flex-direction: row; justify-content: space-between; }",
    ".twikoo .tk-row.actions { justify-content: flex-end; align-items: center; margin-top: 1rem; margin-bottom: 1rem; margin-left: 3.5rem; position: relative; }",
    ".twikoo .tk-row-actions-start { flex: 1; align-items: center; display: flex; }",
    ".twikoo .tk-button { color: currentColor; padding: 9px 15px; border: 1px solid #9093994f; }",
    ".twikoo .tk-button--primary { color: #fff; background: #409eff; border-color: #409eff; }",
  ].join("\\n");
  document.head.appendChild(style);

  window.twikoo = {
    async init({ el, path }) {
      const mount = typeof el === "string" ? document.querySelector(el) : el;
      if (!mount) return;
      mount.innerHTML = \`
        <div class="twikoo" data-mock-path="\${path}">
          <div class="tk-comments">
            <div class="tk-submit">
              <div class="tk-row">
                <div class="tk-avatar"><span class="tk-icon"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg></span></div>
                <div class="tk-col">
                  <div class="tk-meta-input">
                    <div class="tk-input"><input placeholder="昵称" /></div>
                    <div class="tk-input"><input placeholder="邮箱" /></div>
                    <div class="tk-input"><input placeholder="网址" /></div>
                  </div>
                  <div class="tk-input"><textarea placeholder="发表评论"></textarea></div>
                </div>
              </div>
              <div class="tk-row actions">
                <div class="tk-row-actions-start">
                  <span class="OwO-logo"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45"/></svg></span>
                </div>
                <button type="button" class="tk-button tk-preview tk-button--small">预览</button>
                <button type="button" class="tk-button tk-send tk-button--primary tk-button--small is-disabled" disabled>发送</button>
              </div>
            </div>
          </div>
        </div>
      \`;
    },
  };
})();
`;

async function inspectTwikooRendering(page: Page) {
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    document.querySelector("twikoo-comments")?.scrollIntoView({ behavior: "instant" });
  });
  await page.waitForSelector(".twikoo .tk-submit", { timeout: 10_000 });

  return page.evaluate(() => {
    const svgs = Array.from(document.querySelectorAll(".twikoo svg")).map((svg) => {
      const rect = svg.getBoundingClientRect();
      return { w: Math.round(rect.width), h: Math.round(rect.height) };
    });
    const meta = document.querySelector<HTMLElement>(".twikoo .tk-meta-input");
    const textarea = document.querySelector<HTMLTextAreaElement>(".twikoo textarea");
    const actionsRow = document.querySelector<HTMLElement>(".twikoo .tk-row.actions");
    const sendBtn = document.querySelector<HTMLElement>(".twikoo .tk-send");
    const twikooRoot = document.querySelector<HTMLElement>(".twikoo");
    return {
      styleCount: document.head.querySelectorAll("style[data-twikoo]").length,
      maxSvgW: Math.max(0, ...svgs.map((s) => s.w)),
      maxSvgH: Math.max(0, ...svgs.map((s) => s.h)),
      metaDisplay: meta ? getComputedStyle(meta).display : null,
      textareaMinHeight: textarea ? getComputedStyle(textarea).minHeight : null,
      actionsMarginLeft: actionsRow ? getComputedStyle(actionsRow).marginLeft : null,
      sendOverflowPx:
        sendBtn && twikooRoot
          ? Math.round(sendBtn.getBoundingClientRect().right - twikooRoot.getBoundingClientRect().right)
          : null,
      state: document.querySelector("twikoo-comments")?.getAttribute("data-state"),
    };
  });
}

test.describe("评论区跨页样式自愈与全站图片懒加载/防 CLS 回归验证", () => {
  test(
    "ClientRouter 多次跨页切换后 Twikoo 样式自愈、主题层叠生效且无评论页不残留样式",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      await page.route("**/twikoo.min.js", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: MOCK_TWIKOO_SCRIPT,
        });
      });

      // 0. 从首页动态获取当前首页第一篇文章路径，避免老文章被新帖挤出首页后导致点击超时
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const firstHomePostHref = await page.locator('article a[href^="/posts/"]').first().getAttribute("href");
      expect(firstHomePostHref).toBeTruthy();
      const targetPostHref = firstHomePostHref!;
      const targetPostPath = decodeURIComponent(targetPostHref);

      // 1. 直接进入文章 A
      await page.goto(targetPostHref, { waitUntil: "load" });
      const direct = await inspectTwikooRendering(page);
      expect(direct).toEqual({
        styleCount: 1,
        maxSvgW: expect.any(Number),
        maxSvgH: expect.any(Number),
        metaDisplay: "flex",
        textareaMinHeight: "140px",
        actionsMarginLeft: "0px",
        sendOverflowPx: expect.any(Number),
        state: "ready",
      });
      expect(direct.sendOverflowPx!).toBeLessThanOrEqual(1);
      expect(direct.maxSvgW).toBeLessThanOrEqual(48);
      expect(direct.maxSvgH).toBeLessThanOrEqual(48);

      // 2. 文章 A -> 首页（无评论页应自动释放 style[data-twikoo]）
      await page.locator('nav a[href="/"]').first().click();
      await page.waitForURL((url) => url.pathname === "/");
      await page.waitForFunction(() => document.body.classList.contains("is-home"));
      await page.waitForTimeout(200);
      const onHomeStyles = await page.evaluate(() => document.head.querySelectorAll("style[data-twikoo]").length);
      expect(onHomeStyles).toBe(0);

      // 3. 首页列表 -> 文章 A（核心复现路径：修复前 SVG 飙升至 824px、meta 变为 block）
      await page.locator(`article a[href="${targetPostHref}"]`).first().click();
      await page.waitForURL((url) => decodeURIComponent(url.pathname) === targetPostPath);
      const fromList = await inspectTwikooRendering(page);
      expect(fromList.styleCount).toBe(1);
      expect(fromList.maxSvgW).toBeLessThanOrEqual(48);
      expect(fromList.maxSvgH).toBeLessThanOrEqual(48);
      expect(fromList.metaDisplay).toBe("flex");
      expect(fromList.textareaMinHeight).toBe("140px");

      // 4. 文章 A -> 邻近文章 B（直接文章跳文章）
      await page.locator('nav[aria-label="上下篇导航"] a[href^="/posts/"]').first().click();
      await page.waitForTimeout(300);
      const postToPost = await inspectTwikooRendering(page);
      expect(postToPost.styleCount).toBe(1);
      expect(postToPost.maxSvgW).toBeLessThanOrEqual(48);
      expect(postToPost.metaDisplay).toBe("flex");
      expect(postToPost.textareaMinHeight).toBe("140px");

      // 5. 友链页 -> 首页 -> 文章 A
      await page.locator('nav a[href="/friends/"]').first().click();
      await page.waitForURL("**/friends/");
      const onFriends = await inspectTwikooRendering(page);
      expect(onFriends.styleCount).toBe(1);
      expect(onFriends.metaDisplay).toBe("flex");

      await page.locator('nav a[href="/"]').first().click();
      await page.waitForURL((url) => url.pathname === "/");
      await page.waitForFunction(() => document.body.classList.contains("is-home"));
      await page.locator(`article a[href="${targetPostHref}"]`).first().click();
      await page.waitForURL((url) => decodeURIComponent(url.pathname) === targetPostPath);
      const fromFriendsViaHome = await inspectTwikooRendering(page);
      expect(fromFriendsViaHome.styleCount).toBe(1);
      expect(fromFriendsViaHome.maxSvgW).toBeLessThanOrEqual(48);
      expect(fromFriendsViaHome.metaDisplay).toBe("flex");
      expect(fromFriendsViaHome.textareaMinHeight).toBe("140px");
    },
  );

  test(
    "ClientRouter 原地换页进入含视频文章页应重建活文档媒体节点并按视口激活",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const videoPost = findPublishedPostByBody(/(?:<video\b|^::video\b)/im);
      test.skip(!videoPost, "当前仓库无含视频的已发布文章");

      await clickPostFromArchive(page, videoPost!.title);
      await page.waitForSelector("video", { state: "attached", timeout: 10_000 });

      // 将首个视频滚入视口，验证 <media-video> 重建后触发真实元数据加载与尺寸锁定
      await page.evaluate(() => {
        document.querySelector("video")?.scrollIntoView({ behavior: "instant", block: "center" });
      });

      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const v = document.querySelector<HTMLVideoElement>("video");
              return v ? v.networkState : 0;
            }),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0);

      const videoStates = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLVideoElement>("video")).map((v) => ({
          inMediaHost: Boolean(v.closest("media-video")),
          mutedProp: v.muted,
          preload: v.getAttribute("preload"),
          height: Math.round(v.getBoundingClientRect().height),
          networkState: v.networkState,
        })),
      );
      expect(videoStates.length).toBeGreaterThan(0);
      for (const v of videoStates) {
        expect(v.inMediaHost).toBe(true);
        expect(v.preload).toBe("none");
        expect(v.height).toBeGreaterThan(100);
      }
      expect(videoStates[0]!.mutedProp).toBe(true);
      // 重建后的活文档 <video> 会发起加载（networkState !== 0），而非永久停留在惰性文档态
      expect(videoStates[0]!.networkState).toBeGreaterThan(0);
    },
  );

  test(
    "桌面端站内切入多图文章页：正文全量懒加载、首屏不并发拉取折叠以下大图且 CLS === 0",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const img4x3 = await sharp({
        create: { width: 1200, height: 900, channels: 3, background: { r: 180, g: 130, b: 150 } },
      })
        .webp()
        .toBuffer();

      let holdImages = false;
      let targets = imageTargets([]);
      const heldRoutes: Array<{ fulfill: (opts: object) => Promise<void> }> = [];
      const requestedUrls: string[] = [];

      await page.route(
        (url) => targets(url),
        async (route) => {
          if (route.request().resourceType() === "image") {
            requestedUrls.push(route.request().url());
            if (holdImages) {
              heldRoutes.push(route);
            } else {
              await route.fulfill({ status: 200, contentType: "image/webp", body: img4x3 });
            }
          } else {
            await route.fallback();
          }
        },
      );

      await page.addInitScript(() => {
        const w = window as unknown as { testClsTotal: number };
        w.testClsTotal = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
            if (!shift.hadRecentInput) {
              w.testClsTotal += shift.value;
            }
          }
        }).observe({ type: "layout-shift", buffered: true });
      });

      const publishedPosts = getPublishedPosts();
      const mdMultiImgPost = publishedPosts.find(
        (post) => Boolean(post.image) && countExternalImagesInBody(post.body).markdown >= 6,
      );
      const galleryMultiImgPost = publishedPosts.find(
        (post) => /^:::gallery\b/m.test(post.body) && countExternalImagesInBody(post.body).total >= 4,
      );
      test.skip(!mdMultiImgPost, "当前仓库无含 ≥ 6 张外链 Markdown 图片的带封面已发布文章");

      await page.goto("/archive/", { waitUntil: "load" });
      targets = imageTargets([mdMultiImgPost!]);
      const mdPostLink = page.locator("a[data-archive-post]", { hasText: mdMultiImgPost!.title }).first();
      const mdPostHref = await mdPostLink.getAttribute("href");
      expect(mdPostHref).toBeTruthy();

      await page.waitForTimeout(300);
      await page.evaluate(() => {
        (window as unknown as { testClsTotal: number }).testClsTotal = 0;
      });
      requestedUrls.length = 0;
      holdImages = true;

      await mdPostLink.click();
      await page.waitForURL((url) => decodeURIComponent(url.pathname) === decodeURIComponent(mdPostHref!));
      await page.waitForTimeout(700);

      const before = await page.evaluate(() => {
        const cover = document.querySelector("#post-cover")!;
        const md = document.querySelector(".custom-md")!;
        const proseImgs = Array.from(document.querySelectorAll<HTMLImageElement>(".custom-md img"));
        return {
          coverH: Math.round(cover.getBoundingClientRect().height),
          mdTop: Math.round(md.getBoundingClientRect().top),
          proseCount: proseImgs.length,
          allLazy: proseImgs.every((img) => img.getAttribute("loading") === "lazy"),
          allAsync: proseImgs.every((img) => img.getAttribute("decoding") === "async"),
          allHaveDimsOrRatio: proseImgs.every(
            (img) =>
              (Boolean(img.getAttribute("width")) && Boolean(img.getAttribute("height"))) ||
              /aspect-ratio\s*:/i.test(img.getAttribute("style") || ""),
          ),
        };
      });

      expect(before.proseCount).toBeGreaterThanOrEqual(6);
      expect(before.allLazy).toBe(true);
      expect(before.allAsync).toBe(true);
      expect(before.allHaveDimsOrRatio).toBe(true);
      // 封面加载前即锁定高度（约 600px），不再塌陷为 0px
      expect(before.coverH).toBeGreaterThan(400);
      // 首屏未滚动时不应一次性把全部外链图（封面 + 正文）并发拉取
      expect(requestedUrls.length).toBeLessThan(before.proseCount + 1);

      // 释放挂起的外链图片，验证加载前后布局零偏移
      holdImages = false;
      for (const r of heldRoutes.splice(0)) {
        await r.fulfill({ status: 200, contentType: "image/webp", body: img4x3 }).catch(() => {});
      }
      await page.waitForTimeout(500);

      const after = await page.evaluate(() => ({
        coverH: Math.round(document.querySelector("#post-cover")!.getBoundingClientRect().height),
        mdTop: Math.round(document.querySelector(".custom-md")!.getBoundingClientRect().top),
        clsTotal: (window as unknown as { testClsTotal: number }).testClsTotal,
      }));

      expect(Math.abs(after.coverH - before.coverH)).toBeLessThanOrEqual(1);
      expect(Math.abs(after.mdTop - before.mdTop)).toBeLessThanOrEqual(1);
      expect(after.clsTotal).toBe(0);

      // 同理校验 :::gallery 画廊密集文章（动态定位，不绑定固定图片数量）
      if (galleryMultiImgPost) {
        targets = imageTargets([galleryMultiImgPost]);
        const galleryPostHref = await resolvePostHrefFromArchive(page, galleryMultiImgPost.title);
        requestedUrls.length = 0;
        await page.goto(galleryPostHref, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(500);
        const galleryMetrics = await page.evaluate(() => {
          const proseImgs = Array.from(document.querySelectorAll<HTMLImageElement>(".custom-md img"));
          return {
            count: proseImgs.length,
            allLazy: proseImgs.every((img) => img.getAttribute("loading") === "lazy"),
            allAsync: proseImgs.every((img) => img.getAttribute("decoding") === "async"),
            allHaveDimsOrRatio: proseImgs.every(
              (img) =>
                (Boolean(img.getAttribute("width")) && Boolean(img.getAttribute("height"))) ||
                /aspect-ratio\s*:/i.test(img.getAttribute("style") || ""),
            ),
          };
        });
        expect(galleryMetrics.count).toBeGreaterThanOrEqual(4);
        expect(galleryMetrics.allLazy).toBe(true);
        expect(galleryMetrics.allAsync).toBe(true);
        expect(galleryMetrics.allHaveDimsOrRatio).toBe(true);
        expect(requestedUrls.length).toBeLessThan(galleryMetrics.count);
      }
    },
  );

  test("移动端首页文章列表封面加载前锁定占位且 CLS === 0", { tag: ["@mobile", "@chromium"] }, async ({ page }) => {
    const img4x3 = await sharp({
      create: { width: 1200, height: 900, channels: 3, background: { r: 100, g: 140, b: 200 } },
    })
      .webp()
      .toBuffer();

    let holdImages = true;
    const heldRoutes: Array<{ fulfill: (opts: object) => Promise<void> }> = [];
    const requestedUrls: string[] = [];

    await page.route(imageTargets(getPublishedPosts(), true), async (route) => {
      if (route.request().resourceType() === "image") {
        requestedUrls.push(route.request().url());
        if (holdImages) {
          heldRoutes.push(route);
        } else {
          await route.fulfill({ status: 200, contentType: "image/webp", body: img4x3 });
        }
      } else {
        await route.fallback();
      }
    });

    await page.addInitScript(() => {
      const w = window as unknown as { testClsTotal: number };
      w.testClsTotal = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) {
            w.testClsTotal += shift.value;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);

    const before = await page.evaluate(() => ({
      firstCoverH: Math.round(document.querySelector("article a:has(img)")!.getBoundingClientRect().height),
      secondCardTop: Math.round(document.querySelector("article:nth-of-type(2)")!.getBoundingClientRect().top),
    }));

    expect(before.firstCoverH).toBeGreaterThan(100);

    holdImages = false;
    for (const r of heldRoutes.splice(0)) {
      await r.fulfill({ status: 200, contentType: "image/webp", body: img4x3 }).catch(() => {});
    }
    await page.waitForTimeout(500);

    const after = await page.evaluate(() => ({
      firstCoverH: Math.round(document.querySelector("article a:has(img)")!.getBoundingClientRect().height),
      secondCardTop: Math.round(document.querySelector("article:nth-of-type(2)")!.getBoundingClientRect().top),
      clsTotal: (window as unknown as { testClsTotal: number }).testClsTotal,
    }));

    expect(Math.abs(after.firstCoverH - before.firstCoverH)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.secondCardTop - before.secondCardTop)).toBeLessThanOrEqual(1);
    expect(after.clsTotal).toBe(0);
  });
});
