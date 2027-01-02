/**
 * 处理侧边栏折叠卡片展开点击（供事件委托与浏览器组件测试共享同一生产路径）
 */
export function handleWidgetCollapseClick(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const expandBtn = target.closest<HTMLElement>('widget-collapse[data-is-collapsed="true"] .expand-btn');
  if (!expandBtn) return false;

  const widget = expandBtn.closest<HTMLElement>("widget-collapse");
  const targetId = widget?.dataset.id;
  const wrapper = targetId ? widget?.querySelector<HTMLElement>(`#${CSS.escape(targetId)}`) : null;
  wrapper?.classList.remove("collapsed");
  expandBtn.classList.add("hidden");
  return true;
}
