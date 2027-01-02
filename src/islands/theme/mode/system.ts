import { AUTO_MODE } from "@config/appearance/theme";
import { getStoredTheme, applyThemeToDocument } from "@utils/browser/preferences";
/** 自动模式下跟随系统主题，独立于切换器的挂载状态。 */
export function listenForSystemTheme() {
  // Why: 由全局监听统一负责 AUTO_MODE 下的系统深浅色变化，确保跨壳层进入无 <theme-toggle> 的 /404/ 页面后仍实时生效。
  const colorSchemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  colorSchemeMedia.addEventListener("change", () => {
    const mode = getStoredTheme();
    if (mode === AUTO_MODE) {
      applyThemeToDocument(mode);
    }
  });
}
