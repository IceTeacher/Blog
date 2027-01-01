import type { LightDarkMode } from "@config/types";
import { AUTO_MODE, DARK_MODE, DEFAULT_THEME, LIGHT_MODE } from "@constants/layout";

const THEME_STORAGE_KEY = "theme";
const HUE_STORAGE_KEY = "hue";
const FALLBACK_HUE = 250;

/**
 * 读取站点配置默认色相（通过 body/config-carrier data-hue 注入，避免在客户端导入整套配置）
 */
export function getDefaultHue(): number {
  if (typeof document === "undefined") return FALLBACK_HUE;
  const carrier = document.getElementById("config-carrier");
  const raw = carrier?.dataset.hue;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isNaN(parsed) ? FALLBACK_HUE : parsed;
}

/**
 * 规范化色相数值至 [0, 360] 整数区间
 */
export function clampHue(hue: number): number {
  if (!Number.isFinite(hue)) return FALLBACK_HUE;
  return Math.min(360, Math.max(0, Math.round(hue)));
}

/**
 * 读取用户已持久化的主题色相
 */
export function getStoredHue(): number {
  if (typeof localStorage === "undefined") return getDefaultHue();
  const stored = localStorage.getItem(HUE_STORAGE_KEY);
  if (!stored) return getDefaultHue();
  const parsed = Number.parseInt(stored, 10);
  return Number.isNaN(parsed) ? getDefaultHue() : clampHue(parsed);
}

/**
 * 将色相值应用到根元素 CSS 变量 `--hue`
 */
export function applyHueToDocument(hue: number, targetDoc: Document = document): void {
  const safeHue = clampHue(hue);
  targetDoc.documentElement.style.setProperty("--hue", String(safeHue));
}

/**
 * 持久化并立即应用色相值
 */
export function setHue(hue: number): number {
  const safeHue = clampHue(hue);
  localStorage.setItem(HUE_STORAGE_KEY, String(safeHue));
  applyHueToDocument(safeHue);
  return safeHue;
}

/**
 * 读取用户已持久化的明暗主题模式
 */
export function getStoredTheme(): LightDarkMode {
  if (typeof localStorage === "undefined") return DEFAULT_THEME;
  const raw = localStorage.getItem(THEME_STORAGE_KEY);
  if (raw === LIGHT_MODE || raw === DARK_MODE || raw === AUTO_MODE) {
    return raw;
  }
  return DEFAULT_THEME;
}

/**
 * 计算某明暗模式在当前系统偏好下是否应启用深色模式
 */
export function shouldUseDarkClass(theme: LightDarkMode): boolean {
  if (theme === DARK_MODE) return true;
  if (theme === LIGHT_MODE) return false;
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * 将明暗主题同步到指定文档根节点（支持 ClientRouter `astro:before-swap` 提前同步到 newDocument）
 *
 * Why: 在视图过渡切换新旧文档时，若不提前把当前 `.dark` 类与 `--hue` 同步至 `event.newDocument`，
 * 页面会在交换瞬间闪烁回默认亮色主题。
 */
export function applyThemeToDocument(
  theme: LightDarkMode,
  targetDoc: Document = document,
  codeTheme = "github-dark",
): void {
  const isDark = shouldUseDarkClass(theme);
  targetDoc.documentElement.classList.toggle("dark", isDark);
  targetDoc.documentElement.dataset.themeMode = theme;
  targetDoc.documentElement.setAttribute("data-theme", codeTheme);
}

/**
 * 持久化并立即应用明暗主题模式
 */
export function setTheme(theme: LightDarkMode): void {
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  // Why: 切换明暗模式瞬间临时禁用全站 CSS transition 1 帧，避免数百节点同时色彩插值引发 400+ 次重绘与掉帧
  const root = typeof document !== "undefined" ? document.documentElement : null;
  if (root) root.classList.add("theme-switching");
  applyThemeToDocument(theme);
  if (root && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => root.classList.remove("theme-switching"));
    });
  } else if (root) {
    root.classList.remove("theme-switching");
  }
}
