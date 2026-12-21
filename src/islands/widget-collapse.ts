/**
 * 侧边栏折叠卡片群岛（分类/标签超出阈值时按需展开）
 */
export class WidgetCollapseElement extends HTMLElement {
  private abortController: AbortController | null = null;

  connectedCallback(): void {
    if (this.dataset.isCollapsed !== "true") return;

    this.abortController?.abort();
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    const targetId = this.dataset.id;
    const expandBtn = this.querySelector<HTMLElement>(".expand-btn");
    const wrapper = targetId ? this.querySelector<HTMLElement>(`#${CSS.escape(targetId)}`) : null;

    expandBtn?.addEventListener(
      "click",
      () => {
        wrapper?.classList.remove("collapsed");
        expandBtn.classList.add("hidden");
      },
      { signal },
    );
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
    this.abortController = null;
  }
}

export function registerWidgetCollapse(): void {
  if (typeof customElements !== "undefined" && !customElements.get("widget-collapse")) {
    customElements.define("widget-collapse", WidgetCollapseElement);
  }
}

registerWidgetCollapse();
