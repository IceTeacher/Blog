import { getBannerBaseHeightPx } from "@config/appearance/layout";
import type { TransitionBeforePreparationEvent, TransitionBeforeSwapEvent } from "astro:transitions/client";
import { cancelPostLiftAnimations, readPostVtDurationMs, startPostLiftAnimations } from "../animations/controller";

import { measureBannerInnerDeltaY } from "../animations/banner";
import { ensureSourceCoverDecoded, findPrimaryCoverImage, mountCoverBridge } from "./cover-bridge";
import {
  findPostContainerBySlug,
  findRoleElement,
  matchPostContainers,
  type PostVtRole,
  POST_VT_ROLE_NAMES,
} from "./matching";
import { measureElementLineCount, canMorphDesktopTitle, isElementVisibleInViewport } from "./measurement";

/**
 * 文章共享元素视图过渡配对编排器（列表页 ↔ 文章详情页）
 *
 * Why:
 * 1. 动态按需配对同一篇文章的核心视觉主体（`cover` / `title` / `meta`）：
 *    - 全视口任意滚动位（含滚动后位于视口顶端的卡片）均保持一致触发视图过渡，避免同屏点上卡无过渡、点下卡有过渡的断层；
 *    - 移动端（`< 768px`）列表卡片为「封面在上、标题在下」而详情页为「标题在上、封面在下」，
 *      因此移动端仅对 `cover` 执行单主视觉飞行，标题/元数据随卡片错峰柔和浮现；
 *    - 桌面端对 `title` 进行折行数兼容检测（Canvas 零回流测宽），
 *      当首页标题与详情页标题折行数不一致（如 2 行 `72px` ↔ 1 行 `44px`）时跳过文字位图硬变形，
 *      彻底杜绝字号异常缩放、第 2 行裁切与封面踩字暂留；
 *    - 透传来源卡片视口纵坐标 `sourceCardTop`，交由 `animations/controller.ts` 执行壳层同步展开/上收，
 *      确保高端卡片进入/退出时 Banner、侧栏与共享元素同频位移，零越界暂留、零 65vh 巨型 Banner 闪现。
 * 2. 配套的壳层视差与卡片编排动效委托给 `post-transition-animations.ts`，保持单模块职责纯净。
 */

const MOBILE_STACK_BREAKPOINT_PX = 768;
const POST_VT_ROLES = Object.keys(POST_VT_ROLE_NAMES) as PostVtRole[];

interface PendingPostTransition {
  slug: string;
  roles: PostVtRole[];
  goingHome: boolean;
  sourceCoverMedia: HTMLElement | null;
  sourceTitleLines: number | null;
  sourceBannerVisible: boolean;
  sourceCardTop: number;
  beforeBannerInnerDeltaY: number | null;
}

interface PendingCoverBridge {
  targetCoverEl: HTMLElement;
  sourceMedia: HTMLElement | null;
}

let pendingTransition: PendingPostTransition | null = null;
let pendingBridge: PendingCoverBridge | null = null;
let fallbackCleanupTimer: number | null = null;
let transitionEpoch = 0;
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * 清除全部共享元素内联 view-transition-name、瞬态协调类与残留 WAAPI 句柄
 */
export function clearCoverTransition(): void {
  transitionEpoch++;
  if (fallbackCleanupTimer !== null) {
    window.clearTimeout(fallbackCleanupTimer);
    fallbackCleanupTimer = null;
  }

  cancelPostLiftAnimations();
  pendingTransition = null;
  pendingBridge = null;

  if (typeof document === "undefined") return;
  for (const el of document.querySelectorAll<HTMLElement>("[data-vt-role], [data-cover-transition]")) {
    el.style.removeProperty("view-transition-name");
  }
  document.documentElement.classList.remove(
    "vt-post-capturing",
    "vt-title-capturing",
    "vt-cover-active",
    "vt-cover-shell-sync",
  );
  delete document.documentElement.dataset.vtDir;
  delete document.documentElement.dataset.vtCoverReady;
}

/**
 * 在目标文档加载完成后、浏览器拍摄 OLD 快照前，配对共享元素并记录来源页 Banner 可见态与内层视差偏移。
 */
export async function prepareCoverTransitionAfterLoad(event: TransitionBeforePreparationEvent): Promise<void> {
  // Why: 必须在 clearCoverTransition() 之前拦截已取消的旧导航，防止旧请求延迟返回时误清除新导航已写入的共享过渡类。
  if (event.defaultPrevented || event.signal.aborted) return;
  clearCoverTransition();

  if (prefersReducedMotion()) return;
  if (typeof document.startViewTransition !== "function") return;
  if (!event.newDocument) return;

  const matched = matchPostContainers(document, event.newDocument);
  if (!matched) return;

  const goingHome = matched.targetContainer.id !== "post-container";
  const isMobileStacked = window.innerWidth < MOBILE_STACK_BREAKPOINT_PX;
  const bannerThreshold = getBannerBaseHeightPx(window.innerHeight);
  const sourceBannerVisible = window.scrollY < bannerThreshold;
  const sourceCardTop = matched.sourceContainer.getBoundingClientRect().top;

  const candidateRoles: PostVtRole[] = isMobileStacked ? ["cover"] : POST_VT_ROLES;
  const hasCover = Boolean(
    findRoleElement(matched.sourceContainer, "cover") && findRoleElement(matched.targetContainer, "cover"),
  );

  const matchedPairs: Array<{
    role: PostVtRole;
    sourceEl: HTMLElement;
    targetEl: HTMLElement;
  }> = [];

  let sourceTitleLines: number | null = null;

  for (const role of candidateRoles) {
    const sourceEl = findRoleElement(matched.sourceContainer, role);
    const targetEl = findRoleElement(matched.targetContainer, role);
    if (!sourceEl || !targetEl) continue;
    if (!isElementVisibleInViewport(sourceEl)) continue;

    if (role === "title") {
      if (!canMorphDesktopTitle(sourceEl, goingHome, hasCover)) continue;
      sourceTitleLines = measureElementLineCount(sourceEl);
    }

    matchedPairs.push({ role, sourceEl, targetEl });
  }

  if (matchedPairs.length === 0) return;

  let sourceCoverMedia: HTMLElement | null = null;
  const coverPair = matchedPairs.find((pair) => pair.role === "cover");
  if (coverPair) {
    sourceCoverMedia = await ensureSourceCoverDecoded(coverPair.sourceEl, event.signal);
    if (event.signal.aborted) return;

    const targetImg = findPrimaryCoverImage(coverPair.targetEl);
    if (targetImg) {
      targetImg.decoding = "sync";
      targetImg.loading = "eager";
    }
  }

  const beforeBannerInnerDeltaY = measureBannerInnerDeltaY();

  document.documentElement.dataset.vtDir = goingHome ? "exit" : "enter";
  document.documentElement.classList.add("vt-post-capturing");
  if (matchedPairs.some((pair) => pair.role === "title")) {
    document.documentElement.classList.add("vt-title-capturing");
  }

  for (const pair of matchedPairs) {
    pair.sourceEl.style.viewTransitionName = POST_VT_ROLE_NAMES[pair.role];
  }

  pendingTransition = {
    slug: matched.slug,
    roles: matchedPairs.map((pair) => pair.role),
    goingHome,
    sourceCoverMedia,
    sourceTitleLines,
    sourceBannerVisible,
    sourceCardTop,
    beforeBannerInnerDeltaY,
  };
}

/**
 * 在原地壳层换页完成内容挂载、但浏览器尚未拍摄 NEW 快照时激活全部目标共享元素命名，
 * 并在 `viewTransition.ready` 启动协同视差与卡片编排、`viewTransition.finished` 完成清理。
 */
export function activateIncomingCoverTransition(
  adoptedContent: Element,
  goingHome: boolean,
  isHomeChanging: boolean,
  viewTransition: TransitionBeforeSwapEvent["viewTransition"] | undefined,
  onReady?: () => void,
): boolean {
  if (!pendingTransition) return false;

  const isTargetList = adoptedContent.querySelector("#post-container[data-vt-post]") === null;
  const targetContainer = findPostContainerBySlug(adoptedContent, pendingTransition.slug, isTargetList);
  if (!targetContainer) {
    clearCoverTransition();
    return false;
  }

  const appliedRoles: PostVtRole[] = [];
  for (const role of pendingTransition.roles) {
    const targetEl = findRoleElement(targetContainer, role);
    if (!targetEl) continue;
    targetEl.style.viewTransitionName = POST_VT_ROLE_NAMES[role];
    appliedRoles.push(role);
  }

  if (appliedRoles.length === 0) {
    clearCoverTransition();
    return false;
  }

  const { sourceBannerVisible, sourceCardTop, beforeBannerInnerDeltaY, sourceTitleLines, sourceCoverMedia } =
    pendingTransition;
  pendingTransition = null;

  const targetCoverEl = appliedRoles.includes("cover") ? findRoleElement(targetContainer, "cover") : null;
  pendingBridge = targetCoverEl ? { targetCoverEl, sourceMedia: sourceCoverMedia } : null;

  // Why: swapRootAttributes(newDoc) 会重置 <html> 属性，必须在 swap 之后重新写入 data-vt-dir；
  // data-vt-cover-ready 延迟至 finalizeIncomingCoverBridge() 在目标节点挂载进活文档并确认真实像素就绪后写入。
  document.documentElement.dataset.vtDir = goingHome ? "exit" : "enter";
  delete document.documentElement.dataset.vtCoverReady;
  document.documentElement.classList.add("vt-cover-active");
  if (isHomeChanging) {
    document.documentElement.classList.add("vt-cover-shell-sync");
  }

  const handleReady = () => {
    startPostLiftAnimations({
      adoptedContent,
      targetContainer,
      goingHome,
      isHomeChanging,
      sourceBannerVisible,
      sourceCardTop,
      beforeBannerInnerDeltaY,
      activeRoles: appliedRoles,
      sourceTitleLines,
    });
    onReady?.();
  };

  if (viewTransition?.ready) {
    void viewTransition.ready.then(handleReady).catch(() => {
      onReady?.();
    });
  } else {
    handleReady();
  }

  const activeEpoch = transitionEpoch;
  const clearIfCurrentEpoch = () => {
    if (transitionEpoch === activeEpoch) {
      clearCoverTransition();
    }
  };

  if (viewTransition?.finished) {
    void viewTransition.finished.finally(clearIfCurrentEpoch);
  } else {
    fallbackCleanupTimer = window.setTimeout(clearIfCurrentEpoch, readPostVtDurationMs() + 120);
  }

  return true;
}

/**
 * 在目标主内容已挂载进活文档、浏览器拍摄 NEW 快照前的同步窗口内接入封面桥接底图，
 * 仅当目标封面确定具备同步可绘制像素（目标图命中内存缓存或零拷贝源图桥接成功）时才启用单层封面合成。
 */
export function finalizeIncomingCoverBridge(): void {
  const bridge = pendingBridge;
  pendingBridge = null;
  if (!bridge || !bridge.targetCoverEl.isConnected) return;

  const ready = mountCoverBridge(bridge.targetCoverEl, bridge.sourceMedia);
  if (ready) {
    document.documentElement.dataset.vtCoverReady = "true";
  } else {
    delete document.documentElement.dataset.vtCoverReady;
  }
}
