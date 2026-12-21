/**
 * 浏览器 DOM 与剪贴板公共辅助函数
 *
 * Why: 浮层点击外部关闭、代码/友链一键复制等功能在多处复用，统一收敛并做好降级处理。
 */

/**
 * 将文本安全写入剪贴板，优先使用 Clipboard API，并在受限上下文下回退 execCommand
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退至 textarea 方案
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
}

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
