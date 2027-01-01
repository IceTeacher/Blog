/**
 * 浮层点击外部区域自动关闭辅助函数
 *
 * Why: 独立于剪贴板工具 `dom-utils.ts`，避免首页 `router-bridge` 仅因关闭导航浮层而把
 * 文章页才用到的 `copyTextToClipboard`（含 execCommand 回退）拆成额外串行 JS 子请求。
 */

/**
 * 绑定「点击面板外部区域自动关闭」事件，返回清理函数以避免重复监听
 */
export function registerClickOutsideCloser(
  panelId: string,
  ignoreIds: string[],
  closedClass = "float-panel-closed",
): () => void {
  const handler = (event: MouseEvent) => {
    const panel = document.getElementById(panelId);
    const target = event.target;
    if (!panel || !(target instanceof Node)) return;

    for (const id of ignoreIds) {
      const ignored = document.getElementById(id);
      if (ignored === target || ignored?.contains(target)) {
        return;
      }
    }
    panel.classList.add(closedClass);
  };

  document.addEventListener("click", handler);
  return () => document.removeEventListener("click", handler);
}
