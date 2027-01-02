import {
  DESKTOP_BREAKPOINT_PX,
  MAIN_PANEL_OVERLAPS_BANNER_HEIGHT,
  NAVBAR_HEIGHT_PX,
  getBannerBaseHeightPx,
  getBannerExtendOffsetPx,
} from "@config/appearance/layout";
import { updateBannerExtendOffset } from "./banner";
let cachedScrollState: {
  hideBackToTop: boolean | null;
  hideToc: boolean | null;
  hideNavbar: boolean | null;
} = {
  hideBackToTop: null,
  hideToc: null,
  hideNavbar: null,
};

/** 换页后强制刷新浮层和导航栏状态。 */
export function resetScrollStateCache(): void {
  cachedScrollState = { hideBackToTop: null, hideToc: null, hideNavbar: null };
}

/** 将导航和浮层显隐合并到同一帧。 */
export function syncScrollDrivenUI(options: { instantSync?: boolean } = {}): void {
  const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
  const bannerEnabled = Boolean(document.getElementById("banner-wrapper"));
  const bannerBasePx = getBannerBaseHeightPx(window.innerHeight);
  const bannerThreshold = bannerBasePx;
  const instant = Boolean(options.instantSync);

  const backToTopBtn = document.getElementById("back-to-top-btn");
  const toc = bannerEnabled ? document.getElementById("toc-wrapper") : null;
  const navbar = bannerEnabled ? document.getElementById("navbar-wrapper") : null;

  const shouldHideBackToTop = scrollTop <= bannerThreshold;
  const shouldHideToc = scrollTop <= bannerThreshold;

  let shouldHideNavbar = false;
  if (navbar) {
    const isDesktopHome = document.body.classList.contains("is-home") && window.innerWidth >= DESKTOP_BREAKPOINT_PX;
    const effectiveBannerPx = isDesktopHome ? bannerBasePx + getBannerExtendOffsetPx(window.innerHeight) : bannerBasePx;
    const overlapPx = MAIN_PANEL_OVERLAPS_BANNER_HEIGHT * 16;
    const hideThreshold = effectiveBannerPx - NAVBAR_HEIGHT_PX - overlapPx - 16;
    shouldHideNavbar = scrollTop >= hideThreshold;
  }

  const instantTargets: HTMLElement[] = [];

  if (backToTopBtn && (instant || cachedScrollState.hideBackToTop !== shouldHideBackToTop)) {
    cachedScrollState.hideBackToTop = shouldHideBackToTop;
    if (instant && backToTopBtn.classList.contains("hide") !== shouldHideBackToTop) {
      backToTopBtn.classList.add("navbar-instant-reset");
      instantTargets.push(backToTopBtn);
    }
    backToTopBtn.classList.toggle("hide", shouldHideBackToTop);
  }

  if (toc && (instant || cachedScrollState.hideToc !== shouldHideToc)) {
    cachedScrollState.hideToc = shouldHideToc;
    if (instant && toc.classList.contains("toc-hide") !== shouldHideToc) {
      toc.classList.add("navbar-instant-reset");
      instantTargets.push(toc);
    }
    toc.classList.toggle("toc-hide", shouldHideToc);
  }

  if (navbar && (instant || cachedScrollState.hideNavbar !== shouldHideNavbar)) {
    cachedScrollState.hideNavbar = shouldHideNavbar;
    if (instant && navbar.classList.contains("navbar-hidden") !== shouldHideNavbar) {
      // Why: 切页发生滚动位跳变时无论显隐都瞬时同步导航栏，防止退回已滚动列表时在左上角残留半透明导航胶囊
      navbar.classList.add("navbar-instant-reset");
      instantTargets.push(navbar);
    }
    navbar.classList.toggle("navbar-hidden", shouldHideNavbar);
  }

  // Why: 将此前 3 次独立 `void el.offsetHeight` 合并为仅当确有状态变更时的单次异步帧清除，消除切页 3 连同步全文档回流
  if (instantTargets.length > 0) {
    requestAnimationFrame(() => {
      for (const el of instantTargets) {
        el.classList.remove("navbar-instant-reset");
      }
    });
  }
}
/** 将高频滚动事件合并到动画帧中处理。 */
export function listenForScroll() {
  let scrollTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        syncScrollDrivenUI();
        scrollTicking = false;
      });
    },
    { passive: true },
  );

  window.addEventListener(
    "resize",
    () => {
      // 缩放时同步禁用壳层 translate 过渡 1 帧，确保 #main-grid 与 #sidebar-sticky 瞬时对齐无滞后
      document.documentElement.classList.add("layout-resizing");
      updateBannerExtendOffset();
      void document.documentElement.offsetHeight;
      document.documentElement.classList.remove("layout-resizing");
      syncScrollDrivenUI();
    },
    { passive: true },
  );
}
