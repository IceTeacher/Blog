import { expect, test } from "../helpers/e2e-fixture";
import { resolvePostHrefFromArchive } from "../helpers/e2e-navigation";
import { findPublishedPostByBody } from "../helpers/site-data";

/**
 * 解析 Markdown 正文中的 H2/H3 结构（忽略围栏代码块），判断文章后半段是否存在含 ≥2 个 H3 子节的父 H2
 */
function hasMultiChildH2InSecondHalf(body: string): boolean {
  const headings: Array<{ depth: 2 | 3 }> = [];
  let inFence = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^##\s+/.test(line)) headings.push({ depth: 2 });
    else if (/^###\s+/.test(line)) headings.push({ depth: 3 });
  }
  if (headings.length < 8) return false;
  const halfStart = Math.floor(headings.length / 2);
  let h3CountInCurrentH2 = 0;
  for (let i = 0; i < headings.length; i++) {
    if (headings[i]!.depth === 2) {
      h3CountInCurrentH2 = 0;
    } else {
      h3CountInCurrentH2 += 1;
      if (i >= halfStart && h3CountInCurrentH2 >= 2) return true;
    }
  }
  return false;
}

test.describe("2XL 桌面宽屏文章目录高亮与视口联动回归", () => {
  test("深层嵌套章节滚屏时，目录高亮框随视口移动而非从首项拉长至当前标题", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile-"), "文章右侧目录仅在 2XL 桌面宽屏（>=1536px）激活");

    const nestedPost = findPublishedPostByBody(/^## /m, (post) => hasMultiChildH2InSecondHalf(post.body));
    expect(nestedPost, "应至少存在一篇后半段包含多 H3 嵌套章节的已发布文章").toBeDefined();

    await page.setViewportSize({ width: 1600, height: 900 });
    const postHref = await resolvePostHrefFromArchive(page, nestedPost!.title);
    await page.goto(postHref, { waitUntil: "load" });

    // 先滚入首个章节（避开顶部 Banner 与封面图占位，使 #toc-wrapper 显示并让首节进入视口）
    await page.evaluate(() => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      document.getElementById(firstId)?.scrollIntoView({ behavior: "instant", block: "start" });
    });

    // 等待入场动画结束后 <table-of-contents> 完成初始化并渲染高亮指示框
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.height || "0") : 0;
        });
      })
      .toBeGreaterThan(0);

    const initialTop = await page.evaluate(() => {
      const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
      return indicator ? Number.parseFloat(indicator.style.top || "0") : 0;
    });
    expect(initialTop).toBeLessThanOrEqual(4);

    // 动态定位一个位于中后段、嵌套在含多子节 H2 内且自身不是该 H2 首个子节的深层 H3
    // （确保其前序兄弟 H3 会滚出视口，从而严格验证父级 H2 不会跨越前序兄弟拉长高亮条）
    const target = await page.evaluate(() => {
      const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
      for (let i = entries.length - 2; i >= Math.floor(entries.length / 2); i--) {
        const id = decodeURIComponent(entries[i]!.hash.substring(1));
        const heading = document.getElementById(id);
        const ownSection = heading?.parentElement;
        if (heading?.tagName === "H3" && ownSection?.tagName === "SECTION") {
          const parentSection = ownSection.parentElement;
          const siblingSections = parentSection
            ? Array.from(parentSection.children).filter((el) => el.tagName === "SECTION")
            : [];
          const siblingIndex = siblingSections.indexOf(ownSection);
          if (siblingSections.length >= 2 && siblingIndex >= 1) {
            return { idx: i, id, total: entries.length };
          }
        }
      }
      return null;
    });
    expect(target, "文章应包含可用于验证嵌套高亮的深层 H3 子章节").not.toBeNull();

    // 滚动到目标深层 H3（叶子 section 启用 content-visibility: auto，跨万像素跳转时循环对齐直至估算高度收敛）
    await page.evaluate(async (id) => {
      const el = document.getElementById(id);
      if (!el) return;
      for (let attempt = 0; attempt < 10; attempt++) {
        el.scrollIntoView({ behavior: "instant", block: "start" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const top = el.getBoundingClientRect().top;
        if (top >= -20 && top <= window.innerHeight * 0.4) break;
      }
    }, target!.id);

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
          return entries.map((el, i) => (el.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
        });
      })
      .toContain(target!.idx);

    const deepState = await page.evaluate(() => {
      const toc = document.querySelector<HTMLElement>("table-of-contents")!;
      const indicator = toc.querySelector<HTMLElement>("#active-indicator")!;
      const entries = Array.from(toc.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
      const visibleIndices = entries.map((el, i) => (el.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
      const firstVisible = entries[visibleIndices[0]!]!;
      const lastVisible = entries[visibleIndices[visibleIndices.length - 1]!]!;
      const tocRect = toc.getBoundingClientRect();
      return {
        visibleIndices,
        indicatorTop: Number.parseFloat(indicator.style.top || "0"),
        indicatorHeight: Number.parseFloat(indicator.style.height || "0"),
        expectedTop: firstVisible.getBoundingClientRect().top - tocRect.top,
        expectedHeight: lastVisible.getBoundingClientRect().bottom - firstVisible.getBoundingClientRect().top,
      };
    });

    // 1. 首项不得被错误拉入高亮
    expect(deepState.visibleIndices).not.toContain(0);
    // 2. 高亮下标必须严格连续（无祖先跨越未激活子节的空洞）
    for (let k = 1; k < deepState.visibleIndices.length; k++) {
      expect(deepState.visibleIndices[k]).toBe(deepState.visibleIndices[k - 1]! + 1);
    }
    // 3. 高亮指示框已随视口显著下移且尺寸与激活项几何包络一致
    expect(deepState.indicatorTop).toBeGreaterThan(100);
    expect(Math.abs(deepState.indicatorTop - deepState.expectedTop)).toBeLessThanOrEqual(2);
    expect(Math.abs(deepState.indicatorHeight - deepState.expectedHeight)).toBeLessThanOrEqual(2);

    // 滚回首个章节后，指示框应同步回落至首段章节附近
    await page.evaluate(async () => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      const el = document.getElementById(firstId);
      if (!el) return;
      for (let attempt = 0; attempt < 10; attempt++) {
        el.scrollIntoView({ behavior: "instant", block: "start" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const top = el.getBoundingClientRect().top;
        if (top >= -20 && top <= window.innerHeight * 0.4) break;
      }
    });
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.top || "9999") : 9999;
        });
      })
      .toBeLessThanOrEqual(4);
  });

  test("冷启动首次点击目录跳转远端嵌套子章节应精准落位", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile-"), "文章右侧目录仅在 2XL 桌面宽屏（>=1536px）激活");

    const nestedPost = findPublishedPostByBody(/^## /m, (post) => hasMultiChildH2InSecondHalf(post.body));
    expect(nestedPost, "应至少存在一篇后半段包含多 H3 嵌套章节的已发布文章").toBeDefined();

    await page.setViewportSize({ width: 1600, height: 900 });
    const postHref = await resolvePostHrefFromArchive(page, nestedPost!.title);
    await page.goto(postHref, { waitUntil: "load" });

    // 仅滚入首个章节以激活 TOC，确保下方深层章节从未被滚动访问过
    await page.evaluate(() => {
      const firstEntry = document.querySelector<HTMLAnchorElement>("table-of-contents a[href^='#']");
      const firstId = firstEntry ? decodeURIComponent(firstEntry.hash.substring(1)) : "";
      document.getElementById(firstId)?.scrollIntoView({ behavior: "instant", block: "start" });
    });

    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const indicator = document.querySelector<HTMLElement>("table-of-contents #active-indicator");
          return indicator ? Number.parseFloat(indicator.style.height || "0") : 0;
        });
      })
      .toBeGreaterThan(0);

    const target = await page.evaluate(() => {
      const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
      for (let i = entries.length - 2; i >= Math.floor(entries.length / 2); i--) {
        const id = decodeURIComponent(entries[i]!.hash.substring(1));
        const heading = document.getElementById(id);
        const ownSection = heading?.parentElement;
        if (heading?.tagName === "H3" && ownSection?.tagName === "SECTION") {
          const parentSection = ownSection.parentElement;
          const siblingSections = parentSection
            ? Array.from(parentSection.children).filter((el) => el.tagName === "SECTION")
            : [];
          if (siblingSections.length >= 2 && siblingSections.indexOf(ownSection) >= 1) {
            return { idx: i, id, href: entries[i]!.getAttribute("href")! };
          }
        }
      }
      return null;
    });
    expect(target, "文章应包含可用于验证首次点击跳转的深层 H3 子章节").not.toBeNull();

    // Why: 真实用户点击目录链接时，若叶子章节启用 content-visibility: auto 且占位远小于实际高度，
    // 浏览器会按占位高度滚动后再被上方章节展开顶出超过 2000px，因此必须断言首次 click 即精准落位。
    await page.locator(`table-of-contents a[href="${target!.href}"]`).click();

    await expect
      .poll(async () => {
        return page.evaluate((id) => {
          const el = document.getElementById(id);
          return el ? el.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
        }, target!.id);
      })
      .toBeLessThanOrEqual(120);

    const landedTop = await page.evaluate((id) => {
      const el = document.getElementById(id);
      return el ? el.getBoundingClientRect().top : Number.POSITIVE_INFINITY;
    }, target!.id);

    expect(landedTop).toBeGreaterThanOrEqual(-40);
    expect(landedTop).toBeLessThanOrEqual(120);
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const entries = Array.from(document.querySelectorAll<HTMLAnchorElement>("table-of-contents a[href^='#']"));
          return entries.map((a, i) => (a.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
        });
      })
      .toContain(target!.idx);
  });
});
