import { initImageLoader } from "@islands/media/loading/loader";
import { initLazyControls } from "../interaction/delegation";
import { listenForSystemTheme } from "@islands/theme/mode/system";
import { registerPanelClosers, closeAllFloatPanels } from "../shell/panels";
import { revealBanner, updateBannerExtendOffset } from "../shell/banner";
import { listenForScroll, resetScrollStateCache, syncScrollDrivenUI } from "../shell/scroll";
import { registerNavigation, loadCoverTransition } from "./navigation";
/**
 * 全局路由过渡与滚动状态协调器（基于 Astro 7 `<ClientRouter />` 官方生命周期）
 *
 * Why: 使用 Astro `<ClientRouter />` 时，默认的 `swapBodyElement` 会整体替换 `<body>` 并重挂载
 * `transition:persist` 节点，导致 Header 重启 `.onload-animation` 跳变且 Banner 无法连续过渡。
 * 本协调器通过幂等单例绑定，统一管理：
 * 1. 同壳层（MainGridLayout -> MainGridLayout）原地换页：保留 Header/Banner/Sidebar/MainGrid 实时 DOM，
 *    仅替换 `#content-wrapper` 与 `#toc`，实现 0 重挂载、Header 零虚化跳变与 Banner GPU 平滑伸缩；
 * 2. 跨壳层（如 404 <-> 首页）自动回退至 Astro 默认 swap；
 * 3. 滚动驱动的 BackToTop / TOC 显隐 / Navbar 自动隐藏，以及切页回到顶部时的瞬时导航栏复位；
 * 4. 点击外部关闭顶部浮层（主题色板、移动端菜单、搜索面板）与窗口缩放时 4px 对齐重算。
 */

const BRIDGE_KEY = "__rainafterRouterBridgeInitialized";

/** 在当前文档中仅装配一次公共壳层、路由和交互监听。 */
export function initRouterBridge(): void {
  if (typeof window === "undefined") return;
  const globalStore = window as unknown as Record<string, boolean>;
  if (globalStore[BRIDGE_KEY]) return;
  globalStore[BRIDGE_KEY] = true;

  updateBannerExtendOffset();
  revealBanner();
  syncScrollDrivenUI();
  initImageLoader();

  registerPanelClosers();
  listenForScroll();
  listenForSystemTheme();
  registerNavigation();
  document.addEventListener("astro:after-swap", () => {
    resetScrollStateCache();
    closeAllFloatPanels();
    revealBanner();
    syncScrollDrivenUI({ instantSync: true });
  });

  document.addEventListener("astro:page-load", () => {
    revealBanner();
    syncScrollDrivenUI();
  });

  initLazyControls(() => {
    void loadCoverTransition();
  });
}

initRouterBridge();
