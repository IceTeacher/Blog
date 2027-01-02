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

export async function sampleCoverCenterRgb(
  cdp: Awaited<ReturnType<BrowserContext["newCDPSession"]>>,
  rect: { x: number; y: number; width: number; height: number },
  viewportHeight: number,
): Promise<[number, number, number]> {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  const buf = Buffer.from(data, "base64");
  const meta = await sharp(buf).metadata();
  const visibleTop = Math.max(0, rect.y);
  const visibleBottom = Math.min(viewportHeight, rect.y + rect.height);
  const cx = Math.max(0, Math.min(Math.round(rect.x + rect.width / 2), (meta.width ?? 1) - 1));
  const cy = Math.max(0, Math.min(Math.round((visibleTop + visibleBottom) / 2), (meta.height ?? 1) - 1));
  const raw = await sharp(buf).extract({ left: cx, top: cy, width: 1, height: 1 }).raw().toBuffer();
  return [raw[0] ?? 0, raw[1] ?? 0, raw[2] ?? 0];
}

export async function findLargeCosCard(page: Page): Promise<{ idx: number; slug: string; fullSrc: string } | null> {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]"));
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]!;
      const img = card.querySelector<HTMLImageElement>("[data-cover-transition] img[srcset*='imageMogr2']");
      if (!img) continue;
      const fullSrc = img.dataset.fullSrc ?? (img.currentSrc || img.src).split("?")[0] ?? "";
      const fullW = Number.parseInt(img.dataset.fullWidth ?? "0", 10);
      if (fullW >= 1280) {
        return { idx: i, slug: card.dataset.vtPost ?? "", fullSrc };
      }
    }
    return null;
  });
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
