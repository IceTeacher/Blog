import { resolveActiveHeadingRange } from "@utils/content/toc";
/** 合并目录高亮、指示条几何读写与滚动。 */
export function updateIndicator(
  host: HTMLElement,
  tocEl: HTMLElement | null,
  activeIndicator: HTMLElement | null,
  active: boolean[],
  sections: HTMLElement[],
  tocEntries: HTMLAnchorElement[],
  anchorNavTarget: HTMLElement | null,
) {
  let range = resolveActiveHeadingRange(active);

  // Why: 当正文全部滚出视口上方（如进入评论区）时，仅在渲染阶段兜底高亮末项，
  // 绝不回写 `active[lastIdx] = true`，防止用户跳回前文后因末节未触发 IO 离开而永久锁死末项；
  // 同时通过末节几何位置判定，避免顶部封面/导语尚未滚入首节时仅凭 scrollY > 0 误高亮末项。
  if (!range && sections.length > 0 && tocEntries.length > 0) {
    const lastIdx = tocEntries.length - 1;
    const lastSection = sections[lastIdx];
    if (lastSection && lastSection.getBoundingClientRect().bottom <= 0) {
      range = { min: lastIdx, max: lastIdx };
    }
  }

  for (let i = 0; i < tocEntries.length; i++) {
    const entry = tocEntries[i];
    if (!entry) continue;
    entry.classList.toggle("visible", range !== null && i >= range.min && i <= range.max);
  }

  if (!range) return;
  const topmost = tocEntries[range.min];
  const bottommost = tocEntries[range.max];
  if (!topmost || !bottommost) return;

  // 1. 统一几何读取阶段（绝不穿插 DOM 写入）
  const parentRect = activeIndicator ? host.getBoundingClientRect() : null;
  const topRect = topmost.getBoundingClientRect();
  const bottomRect = bottommost.getBoundingClientRect();
  const shouldScrollToc = !anchorNavTarget && Boolean(tocEl);
  const tocHeight = shouldScrollToc && tocEl ? tocEl.clientHeight : 0;
  const topmostOffsetTop = shouldScrollToc ? topmost.offsetTop : 0;
  const bottommostOffsetTop = shouldScrollToc ? bottommost.offsetTop : 0;

  // 2. 统一写入阶段
  if (activeIndicator && parentRect) {
    const top = topRect.top - parentRect.top;
    const height = bottomRect.bottom - topRect.top;
    if (activeIndicator.style.top !== `${top}px` || activeIndicator.style.height !== `${height}px`) {
      activeIndicator.style.top = `${top}px`;
      activeIndicator.style.height = `${height}px`;
    }
  }

  if (shouldScrollToc && tocEl) {
    const targetTop =
      bottomRect.bottom - topRect.top < 0.9 * tocHeight ? topmostOffsetTop - 32 : bottommostOffsetTop - tocHeight * 0.8;
    tocEl.scrollTo({ top: targetTop, left: 0, behavior: "smooth" });
  }
}
