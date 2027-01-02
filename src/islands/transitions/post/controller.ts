import { getBannerBaseHeightPx } from "@config/layout";
import type { TransitionBeforePreparationEvent, TransitionBeforeSwapEvent } from "astro:transitions/client";
import {
  cancelPostLiftAnimations,
  measureBannerInnerDeltaY,
  readPostVtDurationMs,
  startPostLiftAnimations,
} from "@islands/transitions/animations/controller";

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
 *    - 透传来源卡片视口纵坐标 `sourceCardTop`，交由 `post-transition-animations.ts` 执行壳层同步展开/上收，
 *      确保高端卡片进入/退出时 Banner、侧栏与共享元素同频位移，零越界暂留、零 65vh 巨型 Banner 闪现。
 * 2. 配套的壳层视差与卡片编排动效委托给 `post-transition-animations.ts`，保持单模块职责纯净。
 */

export const POST_VT_ROLE_NAMES = {
  cover: "post-cover-hero",
  title: "post-title-hero",
  meta: "post-meta-hero",
} as const;

export type PostVtRole = keyof typeof POST_VT_ROLE_NAMES;

export const COVER_VT_NAME = POST_VT_ROLE_NAMES.cover;

const MOBILE_STACK_BREAKPOINT_PX = 768;
const POST_VT_ROLES = Object.keys(POST_VT_ROLE_NAMES) as PostVtRole[];

interface PendingPostTransition {
  slug: string;
  roles: PostVtRole[];
  goingHome: boolean;
  coverDecodedReady: boolean;
  sourceTitleLines: number | null;
  sourceBannerVisible: boolean;
  sourceCardTop: number;
  beforeBannerInnerDeltaY: number | null;
}

let pendingTransition: PendingPostTransition | null = null;
let fallbackCleanupTimer: number | null = null;
let transitionEpoch = 0;
let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureCanvasCtx(): CanvasRenderingContext2D | null {
  if (measureCanvasCtx !== undefined) return measureCanvasCtx;
  if (typeof document === "undefined") return null;
  try {
    measureCanvasCtx = document.createElement("canvas").getContext("2d");
  } catch {
    measureCanvasCtx = null;
  }
  return measureCanvasCtx;
}

function measureElementLineCount(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const parsedLineHeight = Number.parseFloat(style.lineHeight);
  const fontSize = Number.parseFloat(style.fontSize) || 30;
  const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.2;
  if (lineHeight <= 0 || rect.height <= 0) return 1;
  return Math.max(1, Math.round(rect.height / lineHeight));
}

/**
 * 预测标题在目标布局（详情页 36px 全宽 vs 列表页 30px 去封面宽）下是否保持相同折行数
 *
 * Why: 当首页标题折行高于详情页（例如 2 行 72px vs 1 行 44px）时，对文字位图执行宽高插值
 * 必然出现字号缩水/巨字裁切与残影暂留；通过离屏 Canvas 测宽（<0.05ms、零回流）提前拦截。
 */
function canMorphDesktopTitle(sourceTitleEl: HTMLElement, goingHome: boolean, hasCover: boolean): boolean {
  const sourceLines = measureElementLineCount(sourceTitleEl);
  const text = sourceTitleEl.textContent?.trim() ?? "";
  if (!text) return false;

  const mainContent = document.getElementById("main-content");
  const mainWidth = mainContent?.clientWidth ?? 0;
  const ctx = getMeasureCanvasCtx();
  if (!ctx || mainWidth <= 0) {
    return sourceLines === 1;
  }

  const style = getComputedStyle(sourceTitleEl);
  const fontWeight = style.fontWeight || "700";
  const fontFamily = style.fontFamily || "sans-serif";
  // 列表页 md+：text-3xl (30px)，宽 = mainWidth*(1-0.28)-12-44（有封面）或 mainWidth-52-12-44（无封面）
  // 详情页 md+：text-[2.25rem] (36px)，宽 = mainWidth - 72 (px-9 两侧内边距)
  const targetFontPx = goingHome ? 30 : 36;
  const targetContentWidth = goingHome ? (hasCover ? mainWidth * 0.72 - 56 : mainWidth - 108) : mainWidth - 72;

  if (targetContentWidth <= 120) return false;

  ctx.font = `${fontWeight} ${targetFontPx}px ${fontFamily}`;
  const measuredWidth = ctx.measureText(text).width;
  // 留出 6% 换行安全余量（兼顾中英文断词与字体字距差异）
  const estimatedTargetLines = Math.max(1, Math.ceil(measuredWidth / (targetContentWidth * 0.94)));
  return sourceLines === estimatedTargetLines;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isElementVisibleInViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
}

function findPostContainerBySlug(root: ParentNode, slug: string, excludeDetail: boolean): HTMLElement | null {
  const containers = root.querySelectorAll<HTMLElement>("[data-vt-post]");
  for (const container of containers) {
    if (container.dataset.vtPost !== slug) continue;
    if (excludeDetail && container.id === "post-container") continue;
    if (!excludeDetail && container.id !== "post-container") continue;
    return container;
  }
  return null;
}

function findRoleElement(container: Element, role: PostVtRole): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-vt-role="${role}"]`);
}

function matchPostContainers(
  currentDoc: Document,
  incomingDoc: Document,
): { slug: string; sourceContainer: HTMLElement; targetContainer: HTMLElement } | null {
  const incomingDetail = incomingDoc.querySelector<HTMLElement>("#post-container[data-vt-post]");
  if (incomingDetail?.dataset.vtPost) {
    const slug = incomingDetail.dataset.vtPost;
    const sourceCard = findPostContainerBySlug(currentDoc, slug, true);
    if (sourceCard) {
      return { slug, sourceContainer: sourceCard, targetContainer: incomingDetail };
    }
  }

  const currentDetail = currentDoc.querySelector<HTMLElement>("#post-container[data-vt-post]");
  if (currentDetail?.dataset.vtPost) {
    const slug = currentDetail.dataset.vtPost;
    const targetCard = findPostContainerBySlug(incomingDoc, slug, true);
    if (targetCard) {
      return { slug, sourceContainer: currentDetail, targetContainer: targetCard };
    }
  }

  return null;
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

  let coverDecodedReady = false;
  const coverPair = matchedPairs.find((pair) => pair.role === "cover");
  if (coverPair) {
    const sourceImg = coverPair.sourceEl.querySelector<HTMLImageElement>("img");
    const targetImg = coverPair.targetEl.querySelector<HTMLImageElement>("img");
    let sourceDecoded = Boolean(sourceImg && sourceImg.complete && sourceImg.naturalWidth > 0);

    if (sourceImg && !sourceDecoded && typeof sourceImg.decode === "function") {
      await Promise.race([
        sourceImg
          .decode()
          .then(() => {
            sourceDecoded = Boolean(sourceImg.naturalWidth > 0);
          })
          .catch(() => {}),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 45);
        }),
      ]);
      if (event.signal.aborted) return;
    }

    coverDecodedReady = sourceDecoded;
    if (targetImg) {
      targetImg.decoding = "sync";
      targetImg.loading = "eager";
    }
    if (sourceDecoded && coverPair.targetEl.dataset.imgShimmer) {
      coverPair.targetEl.dataset.imgShimmer = "loaded";
      delete coverPair.targetEl.dataset.imgReveal;
    }
  }

  const beforeBannerInnerDeltaY = measureBannerInnerDeltaY();

  document.documentElement.dataset.vtDir = goingHome ? "exit" : "enter";
  if (coverDecodedReady) {
    document.documentElement.dataset.vtCoverReady = "true";
  }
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
    coverDecodedReady,
    sourceTitleLines,
    sourceBannerVisible,
    sourceCardTop,
    beforeBannerInnerDeltaY,
  };
}

/**
 * 在 `astro:before-preparation` 加载目标文档后、浏览器拍摄 OLD 快照前，
 * 配对 3 组共享元素（封面、标题、元数据行）并记录来源页 Banner 可见态与内层视差偏移。
 */
export function prepareCoverTransition(event: TransitionBeforePreparationEvent): void {
  const originalLoader = event.loader;
  event.loader = async () => {
    await originalLoader();
    await prepareCoverTransitionAfterLoad(event);
  };

  event.signal.addEventListener("abort", () => clearCoverTransition(), { once: true });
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

  const { sourceBannerVisible, sourceCardTop, beforeBannerInnerDeltaY, sourceTitleLines, coverDecodedReady } =
    pendingTransition;
  // Why: swapRootAttributes(newDoc) 会重置 <html> 属性，必须在 swap 之后重新写入 data-vt-*，
  // 确保 ::view-transition 伪元素继承到单层无双影的封面合成变量。
  document.documentElement.dataset.vtDir = goingHome ? "exit" : "enter";
  if (coverDecodedReady) {
    document.documentElement.dataset.vtCoverReady = "true";
  }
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
