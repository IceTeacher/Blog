import { type TransitionBeforeSwapEvent, swapFunctions } from "astro:transitions/client";
import { getBannerBaseHeightPx } from "@config/appearance/layout";
import { syncImagesInRoot } from "@islands/media/loading/loader";
/** 跨布局导航保留 Astro 自带的完整替换流程。 */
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
export function performInPlaceShellSwap(
  newDoc: Document,
  goingHome: boolean,
  viewTransition: TransitionBeforeSwapEvent["viewTransition"] | undefined,
  coverTransitionModule: typeof import("@islands/transitions/post/controller") | null,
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
    if (coverTransitionActive) {
      // Why: 必须在 replaceChildren 将目标封面接入活文档之后、syncImagesInRoot 与 NEW 快照采集之前
      // 同步挂载零拷贝源图桥接，既允许内存缓存命中的目标图直出，又确保未命中缓存时 NEW 快照不空白。
      coverTransitionModule?.finalizeIncomingCoverBridge();
    }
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
