import { animateExitListReveal } from "./list-reveal";
import { animateShellParallax } from "./parallax";

/**
 * 文章共享元素过渡配套的壳层视差与卡片编排动画（WAAPI）
 *
 * Why:
 * 1. 与 `post/controller.ts` 的快照配对职责分离，确保单文件清晰可控；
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
    activeAnimations,
    TRANSITION_EASING,
    goingHome,
    isHomeChanging,
    sourceBannerVisible,
    sourceCardTop,
    targetContainer,
    beforeBannerInnerDeltaY,
    durationMs,
  );

  if (goingHome) {
    animateExitListReveal(
      activeAnimations,
      TRANSITION_EASING,
      adoptedContent,
      targetContainer,
      durationMs,
      activeRoles,
      shellUnfolding,
    );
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
