import fs from "node:fs";
import path from "node:path";
import { expect, test } from "../helpers/e2e-fixture";
import sharp from "sharp";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { countExternalImagesInBody, getPublishedPosts, REPO_ROOT } from "../helpers/site-data";

const COS_HOST = "resource.rainafter.cn";

function isCosOriginalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname === COS_HOST && !parsed.search.includes("imageMogr2");
  } catch {
    return false;
  }
}

test.describe("图片传输优化：灯箱严格单图加载、Banner 分端画质与 fetchpriority 契约", () => {
  test(
    "文章详情页点击单图查看大图仅请求当前原图，按右方向键才按需加载下一张",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      const multiCosPost = getPublishedPosts().find(
        (post) =>
          post.image.includes(COS_HOST) &&
          countExternalImagesInBody(post.body).total >= 3 &&
          post.body.includes(COS_HOST),
      );
      test.skip(!multiCosPost, "当前仓库无含多张 COS 图片的带封面已发布文章");

      const stubImg = await sharp({
        create: { width: 800, height: 600, channels: 3, background: { r: 160, g: 120, b: 140 } },
      })
        .webp()
        .toBuffer();

      const originalReqs: string[] = [];
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
        const reqUrl = route.request().url();
        if (route.request().resourceType() === "image") {
          if (isCosOriginalUrl(reqUrl)) {
            originalReqs.push(reqUrl);
          }
          await route.fulfill({ status: 200, contentType: "image/webp", body: stubImg });
        } else {
          await route.abort();
        }
      });

      const postHref = await resolvePostHrefFromArchive(page, multiCosPost!.title);
      await page.goto(postHref, { waitUntil: "load" });

      // 首屏未点击灯箱前，原图请求必须为 0
      expect(originalReqs).toEqual([]);

      const lightboxImgs = page.locator(".custom-md img[data-full-src]");
      const bodyCosCount = await lightboxImgs.count();
      expect(bodyCosCount).toBeGreaterThanOrEqual(3);

      const firstBodyImg = lightboxImgs.first();
      const secondBodyImg = lightboxImgs.nth(1);
      const firstFullSrc = await firstBodyImg.getAttribute("data-full-src");
      const secondFullSrc = await secondBodyImg.getAttribute("data-full-src");
      expect(firstFullSrc).toBeTruthy();
      expect(secondFullSrc).toBeTruthy();

      await firstBodyImg.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      originalReqs.length = 0;

      // 1. 点击第 1 张正文图：等待 openingAnimationEnd（主图挂载且 bindEvents 完成），原图请求数严格为 1 且精确命中被点击图
      await firstBodyImg.click();
      await page.waitForSelector(".pswp--open img.pswp__img:not(.pswp__img--placeholder)", { timeout: 5_000 });
      await page.waitForTimeout(200);

      expect(originalReqs).toEqual([firstFullSrc]);

      // 2. 在灯箱内按右方向键切到下一张：等待计数器前进后，仅新增 1 次原图请求（累计严格为 2）
      const counter = page.locator(".pswp__counter");
      const counterBefore = (await counter.textContent())?.trim() ?? "";
      await page.keyboard.press("ArrowRight");
      await expect(counter).not.toHaveText(counterBefore);
      await expect.poll(() => originalReqs.length, { timeout: 5_000 }).toBe(2);

      expect(originalReqs).toEqual([firstFullSrc, secondFullSrc]);
    },
  );

  test(
    "桌面端 Banner 命中高画质分端源，且文章页不与封面图争抢 fetchpriority=high",
    { tag: ["@desktop", "@chromium"] },
    async ({ page }) => {
      await page.goto("/", { waitUntil: "load" });

      const homeBannerInfo = await page.evaluate(() => {
        const pic = document.querySelector("#banner picture");
        const img = document.querySelector<HTMLImageElement>("#banner img");
        const avatarImg = document.querySelector<HTMLImageElement>("#sidebar img");
        const sources = Array.from(pic?.querySelectorAll("source") ?? []).map((s) => ({
          media: s.getAttribute("media"),
          type: s.getAttribute("type"),
          srcset: s.getAttribute("srcset") ?? "",
        }));
        return {
          sources,
          currentSrc: img?.currentSrc ?? "",
          bannerPriority: img?.getAttribute("fetchpriority"),
          avatarPriority: avatarImg?.getAttribute("fetchpriority"),
        };
      });

      const desktopAvifSource = homeBannerInfo.sources.find(
        (s) => s.media === "(min-width: 1024px)" && s.type === "image/avif",
      );
      const mobileAvifSource = homeBannerInfo.sources.find((s) => !s.media && s.type === "image/avif");
      expect(desktopAvifSource).toBeTruthy();
      expect(mobileAvifSource).toBeTruthy();

      // 桌面端应命中 desktop media 分支的高画质 AVIF，且文件大小在合理高画质区间（150KB ~ 260KB，低于 328KB 源 JPEG）
      const currentPath = new URL(homeBannerInfo.currentSrc).pathname;
      expect(desktopAvifSource!.srcset).toContain(currentPath);
      const builtDesktopFile = path.join(REPO_ROOT, "dist", currentPath.replace(/^\/+/, ""));
      const desktopSizeKb = fs.statSync(builtDesktopFile).size / 1024;
      expect(desktopSizeKb).toBeGreaterThanOrEqual(150);
      expect(desktopSizeKb).toBeLessThanOrEqual(260);

      // 首页由 #banner 独占 fetchpriority="high"，侧栏头像为 low
      expect(homeBannerInfo.bannerPriority).toBe("high");
      expect(homeBannerInfo.avatarPriority).toBe("low");

      // 进入有封面图的文章详情页：#post-cover 独占 fetchpriority="high"，#banner 不再声明 high
      const coveredPost = getPublishedPosts().find((post) => Boolean(post.image));
      test.skip(!coveredPost, "当前仓库无带封面的已发布文章");
      const postHref = await resolvePostHrefFromArchive(page, coveredPost!.title);
      await page.goto(postHref, { waitUntil: "domcontentloaded" });

      const postPriorities = await page.evaluate(() => ({
        bannerPriority: document.querySelector("#banner img")?.getAttribute("fetchpriority") ?? null,
        coverPriority: document.querySelector("#post-cover img")?.getAttribute("fetchpriority") ?? null,
      }));
      expect(postPriorities.coverPriority).toBe("high");
      expect(postPriorities.bannerPriority).toBeNull();
    },
  );

  test(
    "移动端 Banner 命中轻量化移动源而非桌面高码率源，且 CLS === 0",
    { tag: ["@mobile", "@chromium"] },
    async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { bannerCls: number };
        w.bannerCls = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
            if (!shift.hadRecentInput) w.bannerCls += shift.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      });

      await page.goto("/", { waitUntil: "load" });

      const mobileBanner = await page.evaluate(() => {
        const pic = document.querySelector("#banner picture");
        const img = document.querySelector<HTMLImageElement>("#banner img");
        const desktopAvif = pic?.querySelector('source[media="(min-width: 1024px)"][type="image/avif"]');
        const mobileAvif = pic?.querySelector('source:not([media])[type="image/avif"]');
        return {
          currentSrc: img?.currentSrc ?? "",
          desktopSrcset: desktopAvif?.getAttribute("srcset") ?? "",
          mobileSrcset: mobileAvif?.getAttribute("srcset") ?? "",
          cls: (window as unknown as { bannerCls: number }).bannerCls,
        };
      });

      const currentPath = new URL(mobileBanner.currentSrc).pathname;
      expect(mobileBanner.mobileSrcset).toContain(currentPath);
      expect(mobileBanner.desktopSrcset).not.toContain(currentPath);

      const builtMobileFile = path.join(REPO_ROOT, "dist", currentPath.replace(/^\/+/, ""));
      const mobileSizeKb = fs.statSync(builtMobileFile).size / 1024;
      expect(mobileSizeKb).toBeLessThanOrEqual(80);
      expect(mobileBanner.cls).toBe(0);
    },
  );
});

test("分享和历史邮件保留原图，旧诗词背景仅跳转一次且主题正确", { tag: "@desktop" }, async ({ request }) => {
  const images = path.join(REPO_ROOT, "src/assets/images");
  for (const pathname of ["/images/banner.jpg", "/images/emails/fuwari/banner.jpg"]) {
    const res = await request.get(pathname, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/jpeg");
    expect((await res.body()).equals(fs.readFileSync(path.join(images, "banner.jpg")))).toBe(true);
  }
  for (const theme of ["light", "dark"]) {
    const base = "/poem-card/" + theme;
    const legacy = await request.get(base + ".jpg", { maxRedirects: 0 });
    expect(legacy.status()).toBe(301);
    expect(legacy.headers().location).toBe(base + ".webp");
    const res = await request.get(base + ".webp", { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/webp");
    expect((await res.body()).equals(fs.readFileSync(path.join(images, "poem-card", theme + ".webp")))).toBe(true);
  }
});
