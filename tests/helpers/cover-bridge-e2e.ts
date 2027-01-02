import type { BrowserContext, Page } from "@playwright/test";
import sharp from "sharp";

export async function createSolidWebp(width: number, height: number, r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r, g, b } },
  })
    .webp({ lossless: true })
    .toBuffer();
}

export function createGate(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/**
 * 依据截图实际物理像素尺寸与视口 CSS 尺寸换算取样点，兼容桌面 1x/2x 与移动端（如 Pixel 7 DPR 2.625）
 */
export async function sampleCoverCenterRgb(
  cdp: Awaited<ReturnType<BrowserContext["newCDPSession"]>>,
  rect: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
): Promise<[number, number, number]> {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  const buf = Buffer.from(data, "base64");
  const meta = await sharp(buf).metadata();
  const imgW = meta.width ?? viewport.width;
  const imgH = meta.height ?? viewport.height;
  const scaleX = imgW / viewport.width;
  const scaleY = imgH / viewport.height;
  const visibleLeft = Math.max(0, rect.x);
  const visibleRight = Math.min(viewport.width, rect.x + rect.width);
  const visibleTop = Math.max(0, rect.y);
  const visibleBottom = Math.min(viewport.height, rect.y + rect.height);
  const cssX = (visibleLeft + visibleRight) / 2;
  const cssY = (visibleTop + visibleBottom) / 2;
  const cx = Math.max(0, Math.min(Math.round(cssX * scaleX), imgW - 1));
  const cy = Math.max(0, Math.min(Math.round(cssY * scaleY), imgH - 1));
  const raw = await sharp(buf).extract({ left: cx, top: cy, width: 1, height: 1 }).raw().toBuffer();
  return [raw[0] ?? 0, raw[1] ?? 0, raw[2] ?? 0];
}

export interface CosCardInfo {
  idx: number;
  slug: string;
  fullSrc: string;
}

export async function findCosCards(page: Page, minNaturalWidth = 0): Promise<CosCardInfo[]> {
  return page.evaluate((minW) => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]"));
    const results: Array<{ idx: number; slug: string; fullSrc: string }> = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]!;
      const img = card.querySelector<HTMLImageElement>("[data-cover-transition] img[srcset*='imageMogr2']");
      if (!img) continue;
      const fullSrc = img.dataset.fullSrc ?? (img.currentSrc || img.src).split("?")[0] ?? "";
      const fullW = Number.parseInt(img.dataset.fullWidth ?? "0", 10);
      if (fullW >= minW) {
        results.push({ idx: i, slug: card.dataset.vtPost ?? "", fullSrc });
      }
    }
    return results;
  }, minNaturalWidth);
}

export async function waitForCardCoverReady(page: Page, cardIdx: number): Promise<void> {
  const card = page.locator("#main-content article[data-vt-post]").nth(cardIdx);
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(
    (idx) => {
      const el = document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]").item(idx);
      const img = el?.querySelector<HTMLImageElement>("[data-cover-transition] img");
      return Boolean(img && img.complete && img.naturalWidth > 0);
    },
    cardIdx,
    { timeout: 5000 },
  );
}

export interface CoverTierRouteOptions {
  thumbBody: Buffer;
  detailBody: Buffer;
  getTargetBases: () => ReadonlySet<string>;
  shouldHoldThumb?: (base: string) => boolean;
  thumbGate?: { promise: Promise<void> };
  shouldHoldDetail?: (base: string) => boolean;
  detailGate?: { promise: Promise<void> };
  onThumbRequest?: (url: string, base: string) => void;
  onDetailRequest?: (url: string, base: string) => void;
  cacheHeaders?: Record<string, string>;
}

/**
 * 精准拦截目标数据万象封面图请求（仅接管命中的 `resource.rainafter.cn` 图片），
 * 其余外站资源与写操作一律 `route.fallback()` 交由共享 Fixture 统一守护。
 */
export async function installCoverTierRoute(page: Page, options: CoverTierRouteOptions): Promise<void> {
  await page.route(/^https?:\/\/resource\.rainafter\.cn\//i, async (route) => {
    if (route.request().resourceType() !== "image") {
      await route.fallback();
      return;
    }
    const reqUrl = route.request().url();
    const base = reqUrl.split("?")[0] ?? "";
    const targets = options.getTargetBases();
    if (targets.size > 0 && !targets.has(base)) {
      await route.fallback();
      return;
    }

    const headers = options.cacheHeaders;
    if (/thumbnail\/(320|640)x(?:>|%3E)/i.test(reqUrl)) {
      options.onThumbRequest?.(reqUrl, base);
      if (options.shouldHoldThumb?.(base) && options.thumbGate) {
        await options.thumbGate.promise;
      }
      await route.fulfill({ status: 200, contentType: "image/webp", headers, body: options.thumbBody });
      return;
    }

    if (/thumbnail\/(480|800|1280)x(?:>|%3E)/i.test(reqUrl)) {
      options.onDetailRequest?.(reqUrl, base);
      if (options.shouldHoldDetail?.(base) && options.detailGate) {
        await options.detailGate.promise;
      }
      await route.fulfill({ status: 200, contentType: "image/webp", headers, body: options.detailBody });
      return;
    }

    await route.fallback();
  });
}
