import { DESKTOP_BREAKPOINT_PX, getBannerBaseHeightPx } from "@config/appearance/layout";
import { animateBannerInnerCompensation } from "./banner";
/**
 * 壳层同步位移编排，返回是否已由 `#main-grid` 接管整列纵向联动（避免子容器叠加反向位移）
 */
export function animateShellParallax(
  activeAnimations: Animation[],
  easing: string,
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
      easing,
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
    animateBannerInnerCompensation(activeAnimations, bannerInner, beforeBannerInnerDeltaY, timing);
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
        easing,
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
      animateBannerInnerCompensation(activeAnimations, bannerInner, beforeBannerInnerDeltaY, timing);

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
              easing,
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
            easing,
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
            easing,
          },
        ),
      );
      return true;
    }
  }

  return false;
}
