import {
  DESKTOP_BREAKPOINT_PX,
  MAIN_PANEL_OVERLAPS_BANNER_HEIGHT,
  NAVBAR_HEIGHT_PX,
  getBannerBaseHeightPx,
  getBannerExtendOffsetPx,
} from "@config/layout";
import { registerClickOutsideCloser } from "@utils/browser/click-outside";
import { applyHueToDocument, applyThemeToDocument, getStoredHue, getStoredTheme } from "@utils/browser/preferences";
import { pathsEqual, url } from "@utils/url/path";
import {
  type TransitionBeforePreparationEvent,
  type TransitionBeforeSwapEvent,
  swapFunctions,
} from "astro:transitions/client";
import { initImageLoader, syncImagesInRoot } from "@islands/media/loading/loader";
import { initLazyControls } from "@islands/runtime/interaction/delegation";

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

type CoverTransitionModule = typeof import("@islands/transitions/post/controller");

let coverTransitionModule: CoverTransitionModule | null = null;
let coverTransitionPromise: Promise<CoverTransitionModule | null> | null = null;
let navigationSeq = 0;

/**
 * 按需加载文章共享元素视图过渡模块（首屏冷加载零打包负担，加载失败静默降级不阻断导航并清除失败缓存）
 */
function loadCoverTransition(): Promise<CoverTransitionModule | null> {
  if (coverTransitionModule) return Promise.resolve(coverTransitionModule);
  coverTransitionPromise ??= import("@islands/transitions/post/controller")
    .then((mod) => {
      coverTransitionModule = mod;
      return mod;
    })
    .catch(() => {
      coverTransitionPromise = null;
      return null;
    });
  return coverTransitionPromise;
}

function updateBannerExtendOffset(targetDoc: Document = document): void {
  const offset = getBannerExtendOffsetPx(window.innerHeight);
  targetDoc.documentElement.style.setProperty("--banner-height-extend", `${offset}px`);
}

function revealBanner(): void {
  const banner = document.getElementById("banner");
  if (banner) {
    banner.classList.remove("opacity-0", "scale-105");
  }
}

export function canUseInPlaceShellSwap(newDoc: Document): boolean {
  return Boolean(
    document.getElementById("main-content") &&
    document.getElementById("navbar-wrapper") &&
    document.getElementById("main-grid") &&
    newDoc.getElementById("content-wrapper") &&
    newDoc.getElementById("navbar-wrapper") &&
    newDoc.getElementById("main-grid"),
  );
}

/**
 * 重建由 DOMParser 解析进来的 `<video>/<audio>` 节点
 *
 * Why: DOMParser 产出的媒体节点源自惰性文档，直接 `adoptNode` 到活文档后浏览器不会初始化
 * 其媒体播放栈（导致文章内的 `<video autoplay muted>` 永久停在 paused/readyState=0）。
 * 参照 Astro 官方 `reifyMediaElements` 在活文档重新创建节点并同步 `muted` IDL 属性。
 */
function reifyMediaElements(root: Element): void {
  for (const media of Array.from(root.querySelectorAll<HTMLMediaElement>("video, audio"))) {
    const fresh = document.createElement(media.localName) as HTMLMediaElement;
    for (const attr of Array.from(media.attributes)) {
      fresh.setAttribute(attr.name, attr.value);
    }
    fresh.innerHTML = media.innerHTML;
    if (fresh.hasAttribute("muted")) {
      fresh.muted = true;
    }
    media.replaceWith(fresh);
    const mediaHost = fresh.closest("media-video") as (HTMLElement & { syncVideo?: () => void }) | null;
    mediaHost?.syncVideo?.();
  }
}

/**
 * 原地壳层换页：保留顶部导航、Banner、侧边栏与主栅格实时 DOM 实例，
 * 仅替换主内容区与文章目录，避免节点重挂载导致的动画重启与过渡打断。
 */
function performInPlaceShellSwap(
  newDoc: Document,
  goingHome: boolean,
  viewTransition: TransitionBeforeSwapEvent["viewTransition"] | undefined,
): void {
  const restoreFocus = swapFunctions.saveFocus();
  swapFunctions.deselectScripts(newDoc);
  swapFunctions.swapRootAttributes(newDoc);
  swapFunctions.swapHeadElements(newDoc);

  const wasHome = document.body.classList.contains("is-home");
  const isHomeChanging = wasHome !== goingHome;

  // 先更新主内容区，确保随后挂载的 <table-of-contents> 能立即观测到新文章的标题与 section
  const currentMain = document.getElementById("main-content");
  const incomingContent = newDoc.getElementById("content-wrapper");
  let coverTransitionActive = false;

  if (currentMain && incomingContent) {
    const adoptedContent = document.adoptNode(incomingContent);
    // 激活文章共享元素过渡（若有命中）并预置壳层同步类，避免 #main-grid 过渡滞后污染 NEW 快照
    coverTransitionActive = coverTransitionModule
      ? coverTransitionModule.activateIncomingCoverTransition(
          adoptedContent,
          goingHome,
          isHomeChanging,
          viewTransition,
          () => reifyMediaElements(adoptedContent),
        )
      : false;

    // 原地切换 body 状态类：命中共享过渡或从已滚离 Banner 态切入内页时瞬时落位，防止 65vh 巨型 Banner 闪现
    const snapScrolledBanner =
      !coverTransitionActive &&
      isHomeChanging &&
      !goingHome &&
      window.scrollY >= getBannerBaseHeightPx(window.innerHeight);
    if (snapScrolledBanner) {
      document.documentElement.classList.add("vt-cover-shell-sync");
    }

    document.body.classList.toggle("is-home", goingHome);
    document.body.classList.toggle("enable-banner", newDoc.body.classList.contains("enable-banner"));

    if (!coverTransitionActive) {
      adoptedContent.classList.add("content-enter");
      adoptedContent.addEventListener("animationend", () => adoptedContent.classList.remove("content-enter"), {
        once: true,
      });
    }

    currentMain.replaceChildren(adoptedContent);
    // Why: 无论是否命中视图过渡，都将 `<video>` 媒体栈重建延后至 viewTransition.ready 或下一帧，
    // 彻底避免 swap 同步重建媒体引发 50ms+ LongTask 掉帧。
    if (!coverTransitionActive) {
      requestAnimationFrame(() => reifyMediaElements(adoptedContent));
    }
    syncImagesInRoot(adoptedContent);

    if ((coverTransitionActive && isHomeChanging) || snapScrolledBanner) {
      void document.documentElement.offsetHeight;
    }
    if (snapScrolledBanner) {
      document.documentElement.classList.remove("vt-cover-shell-sync");
    }
  } else {
    document.body.classList.toggle("is-home", goingHome);
    document.body.classList.toggle("enable-banner", newDoc.body.classList.contains("enable-banner"));
  }

  // 原地同步桌面端右侧悬浮文章目录（非文章页则卸载旧目录释放观察器）
  const currentToc = document.getElementById("toc");
  const incomingToc = newDoc.getElementById("toc");
  if (currentToc && incomingToc) {
    currentToc.replaceWith(document.adoptNode(incomingToc));
  }

  // 原地同步移动端页脚
  const currentMobileFooter = document.querySelector("#main-grid > .footer");
  const incomingMobileFooter = newDoc.querySelector("#main-grid > .footer");
  if (currentMobileFooter && incomingMobileFooter) {
    currentMobileFooter.replaceWith(document.adoptNode(incomingMobileFooter));
  }

  // 将目标页 body 中尚未执行过的脚本移入当前文档，由 ClientRouter runScripts() 统一执行
  for (const script of Array.from(newDoc.body.querySelectorAll("script"))) {
    if (script.dataset.astroExec === "" || document.body.contains(script)) continue;
    const type = script.getAttribute("type");
    if (type && type !== "module" && type !== "text/javascript") continue;
    document.body.appendChild(document.adoptNode(script));
  }

  restoreFocus();
}

let cachedScrollState: {
  hideBackToTop: boolean | null;
  hideToc: boolean | null;
  hideNavbar: boolean | null;
} = {
  hideBackToTop: null,
  hideToc: null,
  hideNavbar: null,
};

function resetScrollStateCache(): void {
  cachedScrollState = { hideBackToTop: null, hideToc: null, hideNavbar: null };
}

function syncScrollDrivenUI(options: { instantSync?: boolean } = {}): void {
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

function closeAllFloatPanels(): void {
  for (const id of ["display-setting", "nav-menu-panel", "search-panel", "light-dark-panel"]) {
    document.getElementById(id)?.classList.add("float-panel-closed");
  }
}

export function initRouterBridge(): void {
  if (typeof window === "undefined") return;
  const globalStore = window as unknown as Record<string, boolean>;
  if (globalStore[BRIDGE_KEY]) return;
  globalStore[BRIDGE_KEY] = true;

  updateBannerExtendOffset();
  revealBanner();
  syncScrollDrivenUI();
  initImageLoader();

  registerClickOutsideCloser("display-setting", ["display-setting", "display-settings-switch"]);
  registerClickOutsideCloser("nav-menu-panel", ["nav-menu-panel", "nav-menu-switch"]);
  registerClickOutsideCloser("search-panel", ["search-panel", "search-bar", "search-switch"]);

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

  document.addEventListener("astro:before-preparation", (rawEvent) => {
    const event = rawEvent as TransitionBeforePreparationEvent;
    const seq = ++navigationSeq;

    // Why: 统一冷热加载路径：过渡模块与目标 HTML 的 originalLoader() 并行执行，
    // 过渡模块加载失败时返回 null 静默降级，绝不阻断站内正常导航；仅当当前导航未被更新导航取代时才执行 abort 清理。
    const originalLoader = event.loader;
    event.loader = async () => {
      const [mod] = await Promise.all([loadCoverTransition(), originalLoader()]);
      if (seq !== navigationSeq || event.defaultPrevented || event.signal.aborted) return;
      await mod?.prepareCoverTransitionAfterLoad(event);
    };
    event.signal.addEventListener(
      "abort",
      () => {
        if (seq === navigationSeq) {
          coverTransitionModule?.clearCoverTransition();
        }
      },
      { once: true },
    );
  });

  // ClientRouter 交换文档前同步主题、色相与首页标记，并对同壳层路由启用原地无闪烁换页
  document.addEventListener("astro:before-swap", (rawEvent) => {
    const event = rawEvent as TransitionBeforeSwapEvent;
    const newDoc = event.newDocument;
    if (!newDoc) return;

    applyThemeToDocument(getStoredTheme(), newDoc);
    applyHueToDocument(getStoredHue(), newDoc);
    updateBannerExtendOffset(newDoc);

    const goingHome = event.to ? pathsEqual(event.to.pathname, url("/")) : newDoc.body.classList.contains("is-home");
    newDoc.body.classList.toggle("is-home", goingHome);

    // 首次之后的站内切换标记 is-navigated，关闭子元素错峰 onload-animation 与入场延迟
    newDoc.documentElement.classList.add("is-navigated");
    newDoc.documentElement.style.setProperty("--content-delay", "0ms");

    if (canUseInPlaceShellSwap(newDoc)) {
      event.swap = () => {
        performInPlaceShellSwap(newDoc, goingHome, event.viewTransition);
      };
    } else {
      coverTransitionModule?.clearCoverTransition();
    }
  });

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
