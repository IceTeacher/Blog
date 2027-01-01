import { DESKTOP_BREAKPOINT_PX, getBannerBaseHeightPx } from "@constants/layout";

/**
 * 文章共享元素过渡配套的壳层视差与卡片编排动画（WAAPI）
 *
 * Why:
 * 1. 与 `cover-transition.ts` 的快照配对职责分离，确保单文件清晰可控；
 * 2. 首页顶部进入/退出时，用同一 WAAPI 时钟同步驱动 `#main-grid`、`#banner-wrapper` 与内层 `#banner`
 *    的相对视差偏移（消除 ±15vh 单帧背景图跳变），并在退出回首页时给壳层增加 16ms 微延迟防止卡片顶边甩开下行标题；
 * 3. 退出回列表时让归位卡片的摘要/字数与邻近卡片延后浮现，彻底杜绝大封面回缩踩穿摘要与下条帖子。
 */

const DEFAULT_VT_DURATION_MS = 290;
const TRANSITION_EASING = "cubic-bezier(0.16, 1, 0.3, 1)";

const activeAnimations: Animation[] = [];

/**
 * 读取 CSS 令牌 `--vt-post-duration`（支持 ms/s），保证 WAAPI 与 View Transition 严格同频
 */
export function readPostVtDurationMs(): number {
  if (typeof document === "undefined") return DEFAULT_VT_DURATION_MS;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--vt-post-duration").trim();
  if (!raw) return DEFAULT_VT_DURATION_MS;
  if (raw.endsWith("ms")) {
    const ms = Number.parseFloat(raw);
    return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_VT_DURATION_MS;
  }
  if (raw.endsWith("s")) {
    const sec = Number.parseFloat(raw);
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : DEFAULT_VT_DURATION_MS;
  }
  return DEFAULT_VT_DURATION_MS;
}

/**
 * 测量内层 `#banner` 相对于外层 `#banner-wrapper` 的纵向视差偏移（单位 px）
 */
export function measureBannerInnerDeltaY(): number | null {
  const wrap = document.getElementById("banner-wrapper");
  const inner = document.getElementById("banner");
  if (!wrap || !inner) return null;
  return inner.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
}

/**
 * 取消所有正在运行的壳层/卡片 WAAPI 动画句柄（用于过渡收尾或快速切页中断）
 */
export function cancelPostLiftAnimations(): void {
  for (const anim of activeAnimations.splice(0)) {
    try {
      anim.cancel();
    } catch {
      // 忽略已结束或不支持 cancel 的动画实例
    }
  }
}

export interface PostLiftAnimationOptions {
  adoptedContent: Element;
  targetContainer: HTMLElement;
  goingHome: boolean;
  isHomeChanging: boolean;
  sourceBannerVisible: boolean;
  sourceCardTop: number;
  beforeBannerInnerDeltaY: number | null;
  activeRoles: string[];
  sourceTitleLines: number | null;
}

function animateBannerInnerCompensation(
  bannerInner: HTMLElement | null,
  beforeBannerInnerDeltaY: number | null,
  timing: KeyframeAnimationOptions,
): void {
  const afterBannerInnerDeltaY = measureBannerInnerDeltaY();
  if (!bannerInner || beforeBannerInnerDeltaY === null || afterBannerInnerDeltaY === null) return;
  const fromInnerY = beforeBannerInnerDeltaY - afterBannerInnerDeltaY;
  if (Math.abs(fromInnerY) <= 0.5) return;
  activeAnimations.push(
    bannerInner.animate(
      [{ transform: `translate3d(0, ${fromInnerY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
      timing,
    ),
  );
}

/**
 * 壳层同步位移编排，返回是否已由 `#main-grid` 接管整列纵向联动（避免子容器叠加反向位移）
 */
function animateShellParallax(
  goingHome: boolean,
  isHomeChanging: boolean,
  sourceBannerVisible: boolean,
  sourceCardTop: number,
  targetContainer: HTMLElement,
  beforeBannerInnerDeltaY: number | null,
  durationMs: number,
): boolean {
  const mainGrid = document.getElementById("main-grid");
  const bannerWrap = document.getElementById("banner-wrapper");
  const bannerInner = document.getElementById("banner");
  const navbarWrap = document.getElementById("navbar-wrapper");
  const targetBannerVisible = !goingHome || window.scrollY < getBannerBaseHeightPx(window.innerHeight);
  const extendPx = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--banner-height-extend"),
  );

  // 场景 A（桌面端首页顶部 ↔ 详情页）：#main-grid、#banner-wrapper 与内层 #banner 用同一 WAAPI 时钟同步 30vh 视差
  if (
    isHomeChanging &&
    window.innerWidth >= DESKTOP_BREAKPOINT_PX &&
    sourceBannerVisible &&
    targetBannerVisible &&
    Number.isFinite(extendPx) &&
    extendPx > 0
  ) {
    const fromOffsetY = goingHome ? -extendPx : extendPx;
    // Why: 退出回首页时给壳层下沉增加 16ms 同步微延迟，确保卡片顶边绝不抢先 1 帧甩开下行中的共享标题
    const timing: KeyframeAnimationOptions = {
      duration: goingHome ? durationMs + 25 : durationMs,
      delay: goingHome ? 16 : 0,
      easing: TRANSITION_EASING,
      fill: "backwards",
    };

    if (mainGrid) {
      activeAnimations.push(
        mainGrid.animate(
          [{ transform: `translate3d(0, ${fromOffsetY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          timing,
        ),
      );
    }
    if (bannerWrap) {
      activeAnimations.push(
        bannerWrap.animate(
          [{ transform: `translate3d(0, ${fromOffsetY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          timing,
        ),
      );
    }
    animateBannerInnerCompensation(bannerInner, beforeBannerInnerDeltaY, timing);
    return false;
  }

  // 场景 B（已滚动离开 Banner 的列表卡片 → 详情页，桌面/移动通用）：
  // 1) 当被点击卡片起点高于详情页卡片终态（如滚动后位于视口顶端的卡片）：
  //    令 #banner-wrapper、内层 #banner 与 #main-grid（含侧边栏）自 sourceCardTop 同步下展至终态，
  //    几何上恒保证 bannerBottom < titleTop/coverTop，既保留完整视图过渡又彻底杜绝元素飞越 Banner 暂留；
  // 2) 当被点击卡片位于视口中下部时，Banner 直接以紧凑 35vh 轻柔入场。
  if (!goingHome && !sourceBannerVisible) {
    const targetCardTop = targetContainer.getBoundingClientRect().top;
    const clampedSourceTop = Math.max(0, sourceCardTop);
    const unfoldOffsetY = clampedSourceTop - targetCardTop;

    if (unfoldOffsetY < -12) {
      const fromOffsetY = Math.max(-targetCardTop, unfoldOffsetY);
      // Why: 详情页标题上方多出一行字数/时长（约 32px）且合成器 VT 组首帧晚于 JS WAAPI 约 1 帧，
      // 给壳层下展增加 16ms 微延迟与 +24ms 缓降缓冲，确保卡片顶边全程兜住标题与封面，零 1 帧压线头图。
      const timing: KeyframeAnimationOptions = {
        duration: durationMs + 24,
        delay: 16,
        easing: TRANSITION_EASING,
        fill: "backwards",
      };

      if (mainGrid) {
        activeAnimations.push(
          mainGrid.animate(
            [{ transform: `translate3d(0, ${fromOffsetY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            timing,
          ),
        );
      }
      if (bannerWrap) {
        activeAnimations.push(
          bannerWrap.animate(
            [{ transform: `translate3d(0, ${fromOffsetY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            timing,
          ),
        );
      }
      animateBannerInnerCompensation(bannerInner, beforeBannerInnerDeltaY, timing);

      // 滚落隐藏态的顶部导航栏延后 45ms 柔和滑入，此时卡片与标题已滑离顶部 72px 区域，零叠压
      if (navbarWrap && !navbarWrap.classList.contains("navbar-hidden")) {
        activeAnimations.push(
          navbarWrap.animate(
            [
              { opacity: 0, transform: "translate3d(0, -48px, 0)" },
              { opacity: 1, transform: "translate3d(0, 0, 0)" },
            ],
            {
              duration: Math.max(150, Math.round(durationMs * 0.72)),
              delay: Math.round(durationMs * 0.16),
              easing: TRANSITION_EASING,
              fill: "backwards",
            },
          ),
        );
      }
      return true;
    }

    if (bannerWrap) {
      activeAnimations.push(
        bannerWrap.animate(
          [
            { opacity: 0.35, transform: "translate3d(0, -14px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ],
          {
            duration: Math.round(durationMs * 0.8),
            easing: TRANSITION_EASING,
          },
        ),
      );
    }
    return false;
  }

  // 场景 C（详情页 → 退出回已滚离 Banner 的列表卡片，桌面/移动通用）：
  // 用同一 WAAPI 时钟将 #main-grid 从离场详情卡片纵坐标平滑上收至归位卡片纵坐标，
  // 消除退出瞬间下方邻帖抢占原详情坐标与归位卡片撞字。
  if (goingHome && !targetBannerVisible && mainGrid) {
    const afterCardTop = targetContainer.getBoundingClientRect().top;
    const rawDeltaY = sourceCardTop - afterCardTop;
    if (Math.abs(rawDeltaY) > 16) {
      const fromOffsetY = Math.max(-280, Math.min(320, rawDeltaY));
      activeAnimations.push(
        mainGrid.animate(
          [{ transform: `translate3d(0, ${fromOffsetY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          {
            duration: durationMs,
            easing: TRANSITION_EASING,
          },
        ),
      );
      return true;
    }
  }

  return false;
}

function animateExitListReveal(
  adoptedContent: Element,
  targetContainer: HTMLElement,
  durationMs: number,
  activeRoles: string[],
  shellAscending: boolean,
): void {
  const listCards = Array.from(adoptedContent.querySelectorAll<HTMLElement>("article[data-vt-post]"));
  const targetIdx = listCards.indexOf(targetContainer);
  const isMobile = window.innerWidth < 768;

  activeAnimations.push(
    targetContainer.animate([{ opacity: 0.9 }, { opacity: 1 }], {
      duration: Math.round(durationMs * 0.6),
      easing: TRANSITION_EASING,
    }),
  );

  // 未参与位图共享过渡的标题/元数据（如移动端轴序反转或桌面端折行变化帖）：
  // 等待封面按指数曲线彻底让出文字区（移动端 ~44% / 桌面端 ~46%）后再清晰浮现，杜绝封面踩穿文字。
  const nonSharedHeaderRoles = ["title", "meta"].filter((r) => !activeRoles.includes(r));
  const headerExitDelay = Math.round(durationMs * (isMobile ? 0.44 : 0.46));
  for (const role of nonSharedHeaderRoles) {
    const el = targetContainer.querySelector<HTMLElement>(`[data-vt-role="${role}"]`);
    if (!el) continue;
    activeAnimations.push(
      el.animate(
        [
          { opacity: 0, transform: `translate3d(0, ${isMobile ? 8 : 5}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(135, Math.round(durationMs * 0.52)),
          delay: headerExitDelay,
          easing: TRANSITION_EASING,
          fill: "backwards",
        },
      ),
    );
  }

  const extraExitDelay = Math.round(durationMs * (nonSharedHeaderRoles.length > 0 ? (isMobile ? 0.46 : 0.4) : 0.24));
  for (const extraEl of targetContainer.querySelectorAll<HTMLElement>("[data-vt-card-extra]")) {
    activeAnimations.push(
      extraEl.animate(
        [
          { opacity: 0, transform: "translate3d(0, 6px, 0)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(135, Math.round(durationMs * 0.54)),
          delay: extraExitDelay,
          easing: TRANSITION_EASING,
          fill: "backwards",
        },
      ),
    );
  }

  // Why: 目标卡片上方的兄弟卡片不会与下行/右缩的封面碰撞，自首帧即保持 0.62 可见托底、0ms 延迟；
  // 下方兄弟卡片在桌面端高封面回缩上收（shellAscending）时多留 36% 延迟并微下让道，杜绝高封面下沿挂踩下一篇卡片。
  const deferBelowForTallCover = shellAscending && !isMobile && activeRoles.includes("cover");
  for (let i = 0; i < listCards.length; i++) {
    const sibling = listCards[i];
    if (!sibling || sibling === targetContainer) continue;
    const isAbove = targetIdx >= 0 && i < targetIdx;
    const offsetY = isAbove ? -8 : deferBelowForTallCover ? 22 : 10;
    const startOpacity = isAbove ? 0.62 : deferBelowForTallCover ? 0 : 0.32;
    const delay = isAbove ? 0 : deferBelowForTallCover ? Math.round(durationMs * 0.36) : 30;
    activeAnimations.push(
      sibling.animate(
        [
          { opacity: startOpacity, transform: `translate3d(0, ${offsetY}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(150, Math.round(durationMs * 0.6)),
          delay,
          easing: TRANSITION_EASING,
          fill: "backwards",
        },
      ),
    );
  }
}

/**
 * 在 `viewTransition.ready`（NEW 快照已采集完成、首帧渲染前）启动壳层与卡片编排动画
 */
export function startPostLiftAnimations(options: PostLiftAnimationOptions): void {
  const {
    adoptedContent,
    targetContainer,
    goingHome,
    isHomeChanging,
    sourceBannerVisible,
    sourceCardTop,
    beforeBannerInnerDeltaY,
    activeRoles,
  } = options;

  document.documentElement.classList.remove("vt-post-capturing", "vt-title-capturing");
  const durationMs = readPostVtDurationMs();
  const isMobile = window.innerWidth < 768;
  const cardEnterMs = Math.max(170, Math.round(durationMs * 0.85));

  const shellUnfolding = animateShellParallax(
    goingHome,
    isHomeChanging,
    sourceBannerVisible,
    sourceCardTop,
    targetContainer,
    beforeBannerInnerDeltaY,
    durationMs,
  );

  if (goingHome) {
    animateExitListReveal(adoptedContent, targetContainer, durationMs, activeRoles, shellUnfolding);
    return;
  }

  // 进入详情页编排：若已由 #main-grid 同步下展（高位卡片），仅做柔滑透明度承接，避免与下展位移反向对抗
  if (shellUnfolding) {
    activeAnimations.push(
      adoptedContent.animate([{ opacity: 0.82 }, { opacity: 1 }], {
        duration: cardEnterMs,
        easing: TRANSITION_EASING,
      }),
    );
  } else {
    const cardLiftPx = isMobile ? 10 : !sourceBannerVisible ? 16 : 12;
    activeAnimations.push(
      adoptedContent.animate(
        [
          { opacity: 0.7, transform: `translate3d(0, ${cardLiftPx}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: cardEnterMs,
          easing: TRANSITION_EASING,
        },
      ),
    );
  }

  // 未参与位图共享过渡的详情标题/元数据（移动端轴序反转或桌面端多行折行差帖）：
  // 移动端待封面下移腾出标题与标签区（~40%）后轻盈浮现，桌面端待封面展开稳定（~20%）后浮现，零对撞、零遮挡
  const nonSharedHeaderRoles = ["title", "meta"].filter((r) => !activeRoles.includes(r));
  const headerEnterDelay = Math.round(durationMs * (isMobile ? 0.4 : 0.2));
  for (const role of nonSharedHeaderRoles) {
    const el = targetContainer.querySelector<HTMLElement>(`[data-vt-role="${role}"]`);
    if (!el) continue;
    activeAnimations.push(
      el.animate(
        [
          { opacity: 0, transform: `translate3d(0, ${isMobile ? -6 : 6}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(140, Math.round(durationMs * 0.55)),
          delay: headerEnterDelay,
          easing: TRANSITION_EASING,
          fill: "backwards",
        },
      ),
    );
  }

  // 非共享细节（字数/阅读时间、正文 Markdown）轻微错峰柔和浮现，杜绝逆向穿越标题
  const staggerEls = adoptedContent.querySelectorAll<HTMLElement>("[data-vt-stagger], .markdown-content");
  for (const el of staggerEls) {
    activeAnimations.push(
      el.animate(
        [
          { opacity: 0, transform: "translate3d(0, 8px, 0)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(155, Math.round(durationMs * 0.65)),
          delay: Math.round(durationMs * 0.18),
          easing: TRANSITION_EASING,
          fill: "backwards",
        },
      ),
    );
  }
}
