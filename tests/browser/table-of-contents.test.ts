import { registerTableOfContents } from "@islands/sidebar/toc/element";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

registerTableOfContents();

function getVisibleIndices(entries: readonly HTMLAnchorElement[]): number[] {
  return entries.map((el, i) => (el.classList.contains("visible") ? i : -1)).filter((i) => i >= 0);
}

function mountNestedArticleFixture(options: { topSpacerPx?: number; bottomSpacerPx?: number } = {}): {
  toc: HTMLElement;
  tocInner: HTMLElement;
  indicator: HTMLElement;
  entries: HTMLAnchorElement[];
} {
  const { topSpacerPx = 0, bottomSpacerPx = 1400 } = options;
  document.body.style.margin = "0";
  document.body.innerHTML = `
    <div id="toc-wrapper" style="position: fixed; top: 0; right: 0; width: 260px;">
      <div id="toc-inner-wrapper" style="position: fixed; top: 56px; right: 0; width: 260px; height: 220px; overflow-y: scroll;">
        <div id="toc">
          <div style="height: 32px;"></div>
          <table-of-contents class="group relative block" style="position: relative; display: block;">
            <a href="#doc-h1" style="display: block; height: 36px;">总标题 H1</a>
            <a href="#sec-1" style="display: block; height: 36px;">一、章节一</a>
            <a href="#sec-1-1" style="display: block; height: 36px;">1.1 子节一</a>
            <a href="#sec-1-2" style="display: block; height: 36px;">1.2 子节二</a>
            <a href="#sec-2" style="display: block; height: 36px;">二、章节二</a>
            <a href="#sec-2-1" style="display: block; height: 36px;">2.1 子节一</a>
            <a href="#sec-2-2" style="display: block; height: 36px;">2.2 子节二</a>
            <a href="#sec-2-3" style="display: block; height: 36px;">2.3 子节三</a>
            <div id="active-indicator" style="position: absolute; left: 0; right: 0; top: 0; height: 0;"></div>
          </table-of-contents>
          <div style="height: 32px;"></div>
        </div>
      </div>
    </div>
    <div id="cover-spacer" style="height: ${topSpacerPx}px;"></div>
    <main class="prose" style="width: 800px; animation: none;">
      <section>
        <h1 id="doc-h1" style="height: 80px; margin: 0;">总标题 H1</h1>
        <section>
          <h2 id="sec-1" style="height: 60px; margin: 0;">一、章节一</h2>
          <div style="height: 400px;"></div>
          <section>
            <h3 id="sec-1-1" style="height: 60px; margin: 0;">1.1 子节一</h3>
            <div style="height: 1100px;"></div>
          </section>
          <section>
            <h3 id="sec-1-2" style="height: 60px; margin: 0;">1.2 子节二</h3>
            <div style="height: 1100px;"></div>
          </section>
        </section>
        <section>
          <h2 id="sec-2" style="height: 60px; margin: 0;">二、章节二</h2>
          <div style="height: 300px;"></div>
          <section>
            <h3 id="sec-2-1" style="height: 60px; margin: 0;">2.1 子节一</h3>
            <div style="height: 1200px;"></div>
          </section>
          <section>
            <h3 id="sec-2-2" style="height: 60px; margin: 0;">2.2 子节二</h3>
            <div style="height: 1200px;"></div>
          </section>
          <section>
            <h3 id="sec-2-3" style="height: 60px; margin: 0;">2.3 子节三</h3>
            <div style="height: 1200px;"></div>
          </section>
        </section>
      </section>
    </main>
    <section id="comments-spacer" style="height: ${bottomSpacerPx}px;">评论区占位</section>
  `;

  const toc = document.querySelector<HTMLElement>("table-of-contents")!;
  const tocInner = document.getElementById("toc-inner-wrapper")!;
  const indicator = document.getElementById("active-indicator")!;
  const entries = Array.from(toc.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
  return { toc, tocInner, indicator, entries };
}

describe("<table-of-contents> 嵌套章节高亮、底部兜底隔离、锚点解锁与视口响应", () => {
  beforeEach(async () => {
    await page.viewport(1600, 900);
    window.scrollTo({ top: 0, behavior: "instant" });
    document.body.innerHTML = "";
  });

  afterEach(async () => {
    document.body.innerHTML = "";
    window.scrollTo({ top: 0, behavior: "instant" });
    await page.viewport(1280, 800);
  });

  it("在含外层 H1 与嵌套 H2/H3 的长文中滚屏时，仅高亮视口最末连续段且指示框精确跟随", async () => {
    const { entries, indicator } = mountNestedArticleFixture();

    const sec22 = document.getElementById("sec-2-2")!;
    window.scrollTo({ top: sec22.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });

    await expect.poll(() => getVisibleIndices(entries)).toEqual([6]);
    expect(Number.parseFloat(indicator.style.top)).toBeCloseTo(216, 0);
    expect(Number.parseFloat(indicator.style.height)).toBeCloseTo(36, 0);

    // 滚回 1.2 中部（1.1 已滚出视口，0/1 虽仍相交也不应跨越 1.1 拉长高亮框）
    const sec12 = document.getElementById("sec-1-2")!;
    window.scrollTo({ top: sec12.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });

    await expect.poll(() => getVisibleIndices(entries)).toEqual([3]);
    expect(Number.parseFloat(indicator.style.top)).toBeCloseTo(108, 0);
    expect(Number.parseFloat(indicator.style.height)).toBeCloseTo(36, 0);
  });

  it("滚入正文下方评论区触发末项兜底后跳回前文，不应永久锁死最后一项；顶部未进入首节也不应误亮末项", async () => {
    const { entries, indicator } = mountNestedArticleFixture({ topSpacerPx: 1200, bottomSpacerPx: 1400 });

    // 1. 仅轻滚封面区（scrollY > 0 但正文首节仍在视口之下），绝不能误高亮最后一项
    window.scrollTo({ top: 120, behavior: "instant" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(getVisibleIndices(entries)).toEqual([]);

    // 2. 滚入底部评论区（正文全部滚出视口上方），仅渲染阶段兜底高亮末项 [7]
    const comments = document.getElementById("comments-spacer")!;
    window.scrollTo({ top: comments.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });
    await expect.poll(() => getVisibleIndices(entries)).toEqual([7]);

    // 3. 直接跳回前文 1.2：因末项兜底未污染 active[]，高亮应精确切回 [3] 而非锁死 [7]
    const sec12 = document.getElementById("sec-1-2")!;
    window.scrollTo({ top: sec12.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });
    await expect.poll(() => getVisibleIndices(entries)).toEqual([3]);
    expect(Number.parseFloat(indicator.style.top)).toBeCloseTo(108, 0);
  });

  it("点击已在视口内的目录锚点后，不应锁死后续滚屏的目录容器自动跟随", async () => {
    const { entries, tocInner } = mountNestedArticleFixture();

    const sec12 = document.getElementById("sec-1-2")!;
    window.scrollTo({ top: sec12.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });
    await expect.poll(() => getVisibleIndices(entries)).toEqual([3]);

    // 等待初次目录平滑滚动稳定并记录点击前的真实 scrollTop，消除假阳性
    await expect.poll(() => tocInner.scrollTop).toBeGreaterThanOrEqual(70);
    const scrollTopBeforeClick = tocInner.scrollTop;

    // 点击当前已在视口内的 1.2 锚点（阻止真实跳页，模拟仅微调或重复点击场景）
    entries[3]!.addEventListener("click", (e) => e.preventDefault(), { once: true });
    entries[3]!.click();

    // 继续滚动到底部 2.3：目录容器必须从 scrollTopBeforeClick 继续向下滚动并将末项带入可视区
    const sec23 = document.getElementById("sec-2-3")!;
    window.scrollTo({ top: sec23.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });

    await expect.poll(() => getVisibleIndices(entries)).toEqual([7]);
    await expect.poll(() => tocInner.scrollTop).toBeGreaterThan(scrollTopBeforeClick + 20);

    await expect
      .poll(() => {
        const containerRect = tocInner.getBoundingClientRect();
        const itemRect = entries[7]!.getBoundingClientRect();
        return itemRect.top >= containerRect.top - 2 && itemRect.bottom <= containerRect.bottom + 2;
      })
      .toBe(true);
  });

  it("视口缩窄至 <1536px 时自动休眠并清空高亮类，恢复宽屏后重新追踪当前章节", async () => {
    const { entries, indicator } = mountNestedArticleFixture();

    const sec22 = document.getElementById("sec-2-2")!;
    window.scrollTo({ top: sec22.getBoundingClientRect().top + window.scrollY + 100, behavior: "instant" });
    await expect.poll(() => getVisibleIndices(entries)).toEqual([6]);

    await page.viewport(1280, 900);
    await expect.poll(() => getVisibleIndices(entries)).toEqual([]);

    await page.viewport(1600, 900);
    await expect.poll(() => getVisibleIndices(entries)).toEqual([6]);
    expect(Number.parseFloat(indicator.style.top)).toBeCloseTo(216, 0);
  });
});
