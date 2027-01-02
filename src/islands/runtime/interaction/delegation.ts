import type { LightDarkMode } from "@config/types";
import { AUTO_MODE } from "@config/theme";
import { applyThemeToDocument, getDefaultHue, getStoredHue, getStoredTheme } from "@utils/browser/preferences";

/**
 * 首屏非必需交互群岛的轻量按需懒加载委托
 *
 * Why:
 * 1. 站内搜索（含 Pagefind Worker 客户端）、主题色相滑块、明暗主题切换器与侧边栏展开按钮在首屏未交互前
 *    均无运行时状态需要驱动（首屏主题图标已由 <head> 内联脚本写 `data-theme-mode` + 纯 CSS 零 JS 同步）；
 * 2. 统一通过极简事件委托在用户首次交互瞬间按需 `import()` 对应 Web Component，
 *    可将首页首屏第一方 JS 请求数与体积削减一半以上，同时保证首次点击/输入零丢失且网络异常可重试。
 */

interface ThemeToggleLike extends HTMLElement {
  cycleMode?: () => void;
  selectMode?: (mode: LightDarkMode) => void;
}

let huePickerPromise: Promise<boolean> | null = null;
let themeTogglePromise: Promise<boolean> | null = null;
let siteSearchPromise: Promise<boolean> | null = null;

function ensureHuePicker(): Promise<boolean> {
  if (customElements.get("hue-picker")) return Promise.resolve(true);
  huePickerPromise ??= import("@islands/theme/hue/picker")
    .then(() => true)
    .catch(() => {
      huePickerPromise = null;
      return false;
    });
  return huePickerPromise;
}

function ensureThemeToggle(): Promise<boolean> {
  if (customElements.get("theme-toggle")) return Promise.resolve(true);
  themeTogglePromise ??= import("@islands/theme/mode/toggle")
    .then(() => true)
    .catch(() => {
      themeTogglePromise = null;
      return false;
    });
  return themeTogglePromise;
}

function ensureSiteSearch(): Promise<boolean> {
  if (customElements.get("site-search")) return Promise.resolve(true);
  siteSearchPromise ??= import("@islands/search/ui/element")
    .then(() => true)
    .catch(() => {
      siteSearchPromise = null;
      return false;
    });
  return siteSearchPromise;
}

/**
 * 展开调色盘前同步已持久化的色相值至滑块与重置按钮，避免模块加载窗口期内按键步进基于默认值 250 偏移
 */
function syncHuePanelBeforeHydration(panel: HTMLElement | null): void {
  if (!panel) return;
  const hue = getStoredHue();
  const defaultHue = Number.parseInt(panel.dataset.defaultHue ?? "", 10) || getDefaultHue();
  const slider = panel.querySelector<HTMLInputElement>("#colorSlider");
  const valueDisplay = panel.querySelector<HTMLElement>("#hueValue");
  const resetBtn = panel.querySelector<HTMLButtonElement>("[data-reset-hue]");
  if (slider) slider.value = String(hue);
  if (valueDisplay) valueDisplay.textContent = String(hue);
  if (resetBtn) {
    const isDefault = hue === defaultHue;
    resetBtn.classList.toggle("opacity-0", isDefault);
    resetBtn.classList.toggle("pointer-events-none", isDefault);
  }
}

/**
 * 展开主题菜单前同步当前主题选项高亮与 aria-checked，避免模块加载窗口期菜单状态与当前主题不符
 */
function syncThemeMenuBeforeHydration(themeToggle: Element): void {
  const mode = getStoredTheme();
  themeToggle.querySelectorAll<HTMLButtonElement>("[data-theme-option]").forEach((btn) => {
    const isMatch = btn.dataset.themeOption === mode;
    btn.classList.toggle("current-theme-btn", isMatch);
    btn.setAttribute("aria-checked", String(isMatch));
  });
}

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

/**
 * 绑定首屏导航交互、侧边栏折叠展开与文章共享过渡预热的按需委托
 */
export function initLazyControls(preloadCoverTransition: () => void): void {
  // Why: 由全局监听统一负责 AUTO_MODE 下的系统深浅色变化，确保跨壳层进入无 <theme-toggle> 的 /404/ 页面后仍实时生效。
  const colorSchemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  colorSchemeMedia.addEventListener("change", () => {
    const mode = getStoredTheme();
    if (mode === AUTO_MODE) {
      applyThemeToDocument(mode);
    }
  });

  // 鼠标悬停或键盘聚焦文章卡片链接时静默预热共享元素过渡模块，点击瞬间零等待
  const maybePreloadPostVt = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return;
    if (target.closest("[data-vt-post] a[href]")) {
      preloadCoverTransition();
    }
  };

  document.addEventListener(
    "pointerover",
    (event) => {
      const target = event.target;
      maybePreloadPostVt(target);

      if (!(target instanceof Element) || customElements.get("theme-toggle")) return;
      const themeToggle = target.closest("theme-toggle");
      if (!themeToggle) return;
      void ensureThemeToggle();
      if (target.closest("#scheme-switch")) {
        syncThemeMenuBeforeHydration(themeToggle);
        themeToggle.querySelector<HTMLElement>("#light-dark-panel")?.classList.remove("float-panel-closed");
      }
    },
    { passive: true },
  );

  document.addEventListener(
    "pointerout",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || customElements.get("theme-toggle")) return;
      const themeToggle = target.closest("theme-toggle");
      if (!themeToggle) return;
      const related = event.relatedTarget;
      if (related instanceof Node && themeToggle.contains(related)) return;
      themeToggle.querySelector<HTMLElement>("#light-dark-panel")?.classList.add("float-panel-closed");
    },
    { passive: true },
  );

  document.addEventListener("focusin", (event) => {
    const target = event.target;
    maybePreloadPostVt(target);
    if (!(target instanceof Element)) return;

    if (!customElements.get("site-search") && target.closest("site-search")) {
      void ensureSiteSearch();
    }
    if (!customElements.get("hue-picker") && target.closest("hue-picker")) {
      syncHuePanelBeforeHydration(document.getElementById("display-setting"));
      void ensureHuePicker();
    }
    if (!customElements.get("theme-toggle") && target.closest("theme-toggle")) {
      const themeToggle = target.closest("theme-toggle");
      if (themeToggle) syncThemeMenuBeforeHydration(themeToggle);
      void ensureThemeToggle();
    }
  });

  document.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    if (!customElements.get("site-search") && target.closest("site-search")) {
      void ensureSiteSearch();
    }
    if (!customElements.get("hue-picker") && target.closest("hue-picker")) {
      const slider = target instanceof HTMLInputElement && target.id === "colorSlider" ? target : null;
      const pendingValue = slider?.value ?? null;
      void ensureHuePicker().then((loaded) => {
        if (loaded && slider && pendingValue !== null && slider.isConnected) {
          slider.value = pendingValue;
          slider.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    // 1. 侧边栏折叠卡片展开委托（零首屏独立内联脚本）
    if (handleWidgetCollapseClick(target)) {
      return;
    }

    // 2. 顶部调色盘开关：同步已保存色相并按需加载 <hue-picker>
    if (target.closest("#display-settings-switch")) {
      const panel = document.getElementById("display-setting");
      if (panel && !customElements.get("hue-picker")) {
        syncHuePanelBeforeHydration(panel);
      }
      panel?.classList.toggle("float-panel-closed");
      void ensureHuePicker();
      return;
    }

    // 3. 移动端导航菜单开关
    if (target.closest("#nav-menu-switch")) {
      document.getElementById("nav-menu-panel")?.classList.toggle("float-panel-closed");
      return;
    }

    // 4. 返回顶部按钮
    if (target.closest("#back-to-top-btn")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // 5. 移动端搜索面板开关（未升级前瞬时响应面板显隐，再异步加载 <site-search>）
    if (target.closest("#search-switch") && !customElements.get("site-search")) {
      const panel = document.getElementById("search-panel");
      panel?.classList.toggle("float-panel-closed");
      if (panel && !panel.classList.contains("float-panel-closed")) {
        document.querySelector<HTMLInputElement>("[data-search-mobile]")?.focus();
      }
      void ensureSiteSearch();
      return;
    }

    // 6. 明暗主题切换器首次点击：升级 CustomElement 后直接调用组件方法，避免合成 DOM 点击冒泡误关调色盘
    if (!customElements.get("theme-toggle")) {
      const themeToggle = target.closest<ThemeToggleLike>("theme-toggle");
      const optionBtn = target.closest<HTMLButtonElement>("theme-toggle [data-theme-option]");
      const switchBtn = target.closest<HTMLButtonElement>("theme-toggle #scheme-switch");
      if (themeToggle && (optionBtn || switchBtn)) {
        const chosenMode = optionBtn?.dataset.themeOption as LightDarkMode | undefined;
        void ensureThemeToggle().then((loaded) => {
          if (!loaded || !themeToggle.isConnected) return;
          if (chosenMode) {
            themeToggle.selectMode?.(chosenMode);
          } else {
            themeToggle.cycleMode?.();
          }
        });
      }
    }
  });
}
