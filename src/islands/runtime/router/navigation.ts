import type { TransitionBeforePreparationEvent, TransitionBeforeSwapEvent } from "astro:transitions/client";
import { applyHueToDocument, applyThemeToDocument, getStoredHue, getStoredTheme } from "@utils/browser/preferences";
import { pathsEqual, url } from "@utils/url/path";
import { updateBannerExtendOffset } from "../shell/banner";
import { canUseInPlaceShellSwap, performInPlaceShellSwap } from "./swap";
type CoverTransitionModule = typeof import("@islands/transitions/post/controller");

let coverTransitionModule: CoverTransitionModule | null = null;
let coverTransitionPromise: Promise<CoverTransitionModule | null> | null = null;
let navigationSeq = 0;

/**
 * 按需加载文章共享元素视图过渡模块（首屏冷加载零打包负担，加载失败静默降级不阻断导航并清除失败缓存）
 */
export function loadCoverTransition(): Promise<CoverTransitionModule | null> {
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

/** 为每次导航绑定加载、取消与换页逻辑，过期导航不得修改当前过渡。 */
export function registerNavigation() {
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
        performInPlaceShellSwap(newDoc, goingHome, event.viewTransition, coverTransitionModule);
      };
    } else {
      coverTransitionModule?.clearCoverTransition();
    }
  });
}
