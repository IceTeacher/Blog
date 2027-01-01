import { expect, test } from "../helpers/e2e-fixture";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { findPublishedPostByBody, getPublishedPosts } from "../helpers/site-data";

const MOBILE_AUDIT_VIEWPORTS = [
  { label: "390x844", width: 390, height: 844 },
  { label: "360x800", width: 360, height: 800 },
] as const;

test.describe("跨内核布局几何不变量回归（Chromium / Firefox / WebKit）", () => {
  test("移动端首页卡片封面在各内核下全宽对称且不因 aspect-ratio + max-height 宽度塌缩", async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile-"), "移动端封面跨轴定宽契约");

    for (const vp of MOBILE_AUDIT_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/", { waitUntil: "load" });

      const metrics = await page.evaluate(() => {
        const docEl = document.documentElement;
        const cards = Array.from(document.querySelectorAll<HTMLElement>("#main-content article[data-vt-post]"))
          .slice(0, 4)
          .map((article) => {
            const coverLink = article.querySelector<HTMLElement>("a:has([data-cover-transition])");
            if (!coverLink) return null;
            const artRect = article.getBoundingClientRect();
            const coverRect = coverLink.getBoundingClientRect();
            const cs = getComputedStyle(coverLink);
            const marginLeft = Number.parseFloat(cs.marginLeft) || 0;
            const marginRight = Number.parseFloat(cs.marginRight) || 0;
            return {
              slug: article.dataset.vtPost ?? "",
              artWidth: artRect.width,
              coverWidth: coverRect.width,
              coverHeight: coverRect.height,
              leftGap: coverRect.left - artRect.left,
              rightGap: artRect.right - coverRect.right,
              expectedWidth: artRect.width - marginLeft - marginRight,
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item));

        return {
          overflowX: docEl.scrollWidth - docEl.clientWidth,
          cards,
        };
      });

      expect(metrics.overflowX, `${vp.label} 首页不得横向溢出`).toBeLessThanOrEqual(1);
      expect(metrics.cards.length).toBeGreaterThan(0);

      for (const card of metrics.cards) {
        expect(
          Math.abs(card.leftGap - card.rightGap),
          `${vp.label} 卡片 ${card.slug} 封面左右留白应对称（防 Firefox 宽度塌缩）`,
        ).toBeLessThanOrEqual(1.5);
        expect(
          Math.abs(card.coverWidth - card.expectedWidth),
          `${vp.label} 卡片 ${card.slug} 封面宽度应撑满容器`,
        ).toBeLessThanOrEqual(1.5);
        expect(card.coverHeight).toBeGreaterThan(80);
      }
    }
  });

  test("移动端正文宽表格由可滚动容器包裹且图文网格在 390px/360px 零右溢", async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile-"), "移动端正文表格与多图网格防溢出契约");

    const tablePost = findPublishedPostByBody(/^\|.+\|\s*\r?\n\|[\s:|-]+\|/m);
    expect(tablePost).toBeDefined();
    const tablePostHref = await resolvePostHrefFromArchive(page, tablePost!.title);

    const gridPosts = getPublishedPosts()
      .filter(
        (post) => /^:::gallery\b/m.test(post.body) || (/display:\s*grid/i.test(post.body) && /<img\b/i.test(post.body)),
      )
      .slice(0, 2);
    expect(gridPosts.length).toBeGreaterThan(0);
    const gridPostHrefs: string[] = [];
    for (const post of gridPosts) {
      gridPostHrefs.push(await resolvePostHrefFromArchive(page, post.title));
    }

    // 1. 验证 Markdown 表格在双窄屏下均包裹在无障碍可横向滚动的 .table-wrapper 内，不冲破正文栏
    await page.goto(tablePostHref, { waitUntil: "load" });
    for (const vp of MOBILE_AUDIT_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const tableAudit = await page.evaluate(() => {
        const prose = document.querySelector<HTMLElement>(".custom-md")!;
        const proseRect = prose.getBoundingClientRect();
        const tables = Array.from(prose.querySelectorAll<HTMLTableElement>("table")).map((table) => {
          table.scrollIntoView({ behavior: "instant", block: "center" });
          const wrapper = table.parentElement;
          const wrapperRect = wrapper?.getBoundingClientRect();
          const wrapperCS = wrapper ? getComputedStyle(wrapper) : null;
          return {
            hasWrapper: Boolean(wrapper?.classList.contains("table-wrapper")),
            tabIndex: wrapper?.getAttribute("tabindex"),
            role: wrapper?.getAttribute("role"),
            overflowX: wrapperCS?.overflowX,
            wrapperRight: wrapperRect?.right ?? 0,
            proseRight: proseRect.right,
          };
        });
        return {
          pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          tables,
        };
      });

      expect(tableAudit.pageOverflowX, `${vp.label} 表格页不得横向溢出`).toBeLessThanOrEqual(1);
      expect(tableAudit.tables.length).toBeGreaterThan(0);
      for (const item of tableAudit.tables) {
        expect(item.hasWrapper).toBe(true);
        expect(item.tabIndex).toBe("0");
        expect(item.role).toBe("region");
        expect(item.overflowX).toBe("auto");
        expect(item.wrapperRight).toBeLessThanOrEqual(item.proseRight + 1.5);
      }
    }

    // 2. 验证正文内多图 Grid 在双窄屏下零右溢（防止 50%+50%+gap 或固定 minmax 冲破正文区）
    for (const href of gridPostHrefs) {
      await page.goto(href, { waitUntil: "load" });
      for (const vp of MOBILE_AUDIT_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const gridAudit = await page.evaluate(() => {
          const prose = document.querySelector<HTMLElement>(".custom-md")!;
          const proseRect = prose.getBoundingClientRect();
          const overflows: Array<{ right: number; proseRight: number; tag: string }> = [];
          const grids = Array.from(prose.querySelectorAll<HTMLElement>('.md-gallery-grid, div[style*="grid"]'));
          for (const grid of grids) {
            grid.scrollIntoView({ behavior: "instant", block: "center" });
            const gr = grid.getBoundingClientRect();
            if (gr.right > proseRect.right + 1.5) {
              overflows.push({ right: gr.right, proseRight: proseRect.right, tag: "grid" });
            }
            for (const media of Array.from(grid.querySelectorAll<HTMLElement>("img, video"))) {
              const mr = media.getBoundingClientRect();
              if (mr.width > 0 && mr.right > proseRect.right + 1.5) {
                overflows.push({ right: mr.right, proseRight: proseRect.right, tag: media.tagName.toLowerCase() });
              }
            }
          }
          return {
            gridCount: grids.length,
            pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            overflows,
          };
        });

        expect(gridAudit.gridCount, `${vp.label} ${href} 应至少包含 1 个正文媒体网格`).toBeGreaterThan(0);
        expect(gridAudit.pageOverflowX, `${vp.label} ${href} 不得横向溢出`).toBeLessThanOrEqual(1);
        expect(gridAudit.overflows, `${vp.label} ${href} 正文网格内媒体不得超出正文右边界`).toEqual([]);
      }
    }
  });

  test("移动端诗词卡片作者名保持整体单行不劈断，且卡片不超出正文区", async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile-"), "移动端诗词卡片排版稳定性契约");

    const poemPost = findPublishedPostByBody(/:::poem/);
    test.skip(!poemPost, "当前仓库无包含诗词卡片的已发布文章");

    const postHref = await resolvePostHrefFromArchive(page, poemPost!.title);
    await page.goto(postHref, { waitUntil: "load" });

    const poemAudit = await page.evaluate(() => {
      const prose = document.querySelector<HTMLElement>(".custom-md")!;
      const proseRect = prose.getBoundingClientRect();
      return Array.from(prose.querySelectorAll<HTMLElement>(".poem-card"))
        .slice(0, 3)
        .map((card) => {
          card.scrollIntoView({ behavior: "instant", block: "center" });
          const cardRect = card.getBoundingClientRect();
          const author = card.querySelector<HTMLElement>(".poem-author");
          const authorRect = author?.getBoundingClientRect();
          const authorFontPx = author ? Number.parseFloat(getComputedStyle(author).fontSize) : 16;
          return {
            cardRight: cardRect.right,
            proseRight: proseRect.right,
            authorWhiteSpace: author ? getComputedStyle(author).whiteSpace : null,
            authorHeight: authorRect?.height ?? 0,
            maxSingleLineHeight: authorFontPx * 1.9,
          };
        });
    });

    expect(poemAudit.length).toBeGreaterThan(0);
    for (const item of poemAudit) {
      expect(item.cardRight).toBeLessThanOrEqual(item.proseRight + 1.5);
      expect(item.authorWhiteSpace).toBe("nowrap");
      expect(item.authorHeight).toBeLessThanOrEqual(item.maxSingleLineHeight);
    }
  });
});
