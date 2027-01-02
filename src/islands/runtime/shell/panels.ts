import { registerClickOutsideCloser } from "@utils/browser/click-outside";
/** 统一处理点击浮层外部关闭。 */
export function registerPanelClosers() {
  registerClickOutsideCloser("display-setting", ["display-setting", "display-settings-switch"]);
  registerClickOutsideCloser("nav-menu-panel", ["nav-menu-panel", "nav-menu-switch"]);
  registerClickOutsideCloser("search-panel", ["search-panel", "search-bar", "search-switch"]);
}
/** 切页后清空上页展开的面板。 */
export function closeAllFloatPanels(): void {
  for (const id of ["display-setting", "nav-menu-panel", "search-panel", "light-dark-panel"]) {
    document.getElementById(id)?.classList.add("float-panel-closed");
  }
}
