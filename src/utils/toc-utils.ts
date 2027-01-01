/**
 * 文章目录高亮区间纯函数工具
 *
 * Why: 独立于 DOM/Web Components 运行时，便于在 Node 单元测试中直接验证嵌套章节边界，
 * 避免依赖浏览器全局对象 `HTMLElement`。
 */

export interface ActiveHeadingRange {
  readonly min: number;
  readonly max: number;
}

/**
 * 从章节相交状态数组中解析目录应高亮的最末连续激活区间
 *
 * Why: remark-sectionize 会按标题层级生成嵌套 `<section>`，阅读靠后子章节时，外层祖先章节
 * （如 H1 或含多个子节的长 H2）的 `<section>` 仍与视口相交，而中间已滚出视口的同级子节为 false。
 * 采用自底向上三段逆序扫描，仅取最底部一段连续为 true 的区间 [min, max]，
 * 防止祖先章节将高亮框从目录顶部一路拉长至当前标题。
 */
export function resolveActiveHeadingRange(active: readonly boolean[]): ActiveHeadingRange | null {
  let idx = active.length - 1;
  while (idx >= 0 && !active[idx]) {
    idx--;
  }
  if (idx < 0) return null;

  const max = idx;
  while (idx >= 0 && active[idx]) {
    idx--;
  }
  return { min: idx + 1, max };
}
