/**
 * Playwright E2E 通用语义导航与卡片特征筛选助手
 *
 * Why:
 * 1. 避免 E2E 测试硬编码特定博文 URL 或假设某篇老文章永久停留在首页/第 2 页；
 * 2. 视图过渡门控测试需覆盖「标题折行一致」与「标题折行不一致」两类卡片，
 *    通过与 `src/islands/transitions/post/controller.ts` 同源的折行估算在页面内动态定位，彻底摆脱 `article[i]` 脆弱下标。
 */
import { expect, type Page } from "@playwright/test";

export interface CardMorphFilterOptions {
  readonly expectTitleMorph: boolean;
  readonly fromBottom?: boolean;
  readonly minIndex?: number;
  readonly maxIndexOffsetFromEnd?: number;
}

/**
 * 通过归档页按标题解析某篇已发布文章的真实站内路径（不依赖文章所在分页）
 */
export async function resolvePostHrefFromArchive(page: Page, title: string): Promise<string> {
  await page.goto("/archive/", { waitUntil: "domcontentloaded" });
  const link = page.locator("a[data-archive-post]", { hasText: title }).first();
  await expect(link, `归档页应包含已发布文章：${title}`).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) {
    throw new Error(`归档页文章链接缺少 href：${title}`);
  }
  return href;
}

/**
 * 从归档页通过真实站内链接经 ClientRouter 点击进入指定标题文章
 */
export async function clickPostFromArchive(page: Page, title: string): Promise<string> {
  await page.goto("/archive/", { waitUntil: "load" });
  // WHY：等待冷启动 .onload-animation（fade-in-up 的 translateY(2rem)->0）收口，防止极速点击落偏至相邻归档行。
  await page.waitForFunction(
    () =>
      !document
        .getAnimations()
        .some((a) => (a as CSSAnimation).animationName === "fade-in-up" && a.playState === "running"),
  );
  const link = page.locator("a[data-archive-post]", { hasText: title }).first();
  await expect(link, `归档页应包含已发布文章：${title}`).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) {
    throw new Error(`归档页文章链接缺少 href：${title}`);
  }
  await link.click();
  await page.waitForURL((url) => decodeURIComponent(url.pathname) === decodeURIComponent(href));
  return href;
}

/**
 * 在当前文章列表页（`/` 或 `/2/` 等）按真实渲染特征动态筛选符合条件的带封面文章卡片下标
 */
export async function findDesktopCardIndexByTitleMorph(page: Page, options: CardMorphFilterOptions): Promise<number> {
  return page.evaluate(({ expectTitleMorph, fromBottom = false, minIndex = 0, maxIndexOffsetFromEnd = 0 }) => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("#main-content article"));
    const mainWidth = document.getElementById("main-content")?.clientWidth ?? 0;
    const ctx = document.createElement("canvas").getContext("2d");
    const targetContentWidth = mainWidth - 72;

    const maxIndex = cards.length - 1 - maxIndexOffsetFromEnd;
    const indices: number[] = [];
    for (let i = minIndex; i <= maxIndex; i += 1) {
      indices.push(i);
    }
    if (fromBottom) {
      indices.reverse();
    }

    for (const idx of indices) {
      const card = cards[idx];
      if (!card) continue;
      const cover = card.querySelector<HTMLElement>('[data-vt-role="cover"]');
      const titleEl = card.querySelector<HTMLElement>('[data-vt-role="title"]');
      const link = card.querySelector<HTMLAnchorElement>('a[href^="/posts/"]');
      if (!cover || !titleEl || !link) continue;

      const text = titleEl.textContent?.trim() ?? "";
      if (!text) continue;

      const style = getComputedStyle(titleEl);
      const parsedLineHeight = Number.parseFloat(style.lineHeight);
      const fontSize = Number.parseFloat(style.fontSize) || 30;
      const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.2;
      const sourceLines =
        lineHeight > 0 ? Math.max(1, Math.round(titleEl.getBoundingClientRect().height / lineHeight)) : 1;

      let canMorph = sourceLines === 1;
      if (ctx && targetContentWidth > 120) {
        const fontWeight = style.fontWeight || "700";
        const fontFamily = style.fontFamily || "sans-serif";
        ctx.font = `${fontWeight} 36px ${fontFamily}`;
        const measuredWidth = ctx.measureText(text).width;
        const estimatedTargetLines = Math.max(1, Math.ceil(measuredWidth / (targetContentWidth * 0.94)));
        canMorph = sourceLines === estimatedTargetLines;
      }

      if (canMorph === expectTitleMorph) {
        return idx;
      }
    }

    return -1;
  }, options);
}
