/**
 * 测量内层 `#banner` 相对于外层 `#banner-wrapper` 的纵向视差偏移（单位 px）
 */
export function measureBannerInnerDeltaY(): number | null {
  const wrap = document.getElementById("banner-wrapper");
  const inner = document.getElementById("banner");
  if (!wrap || !inner) return null;
  return inner.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
}
/** 补偿换页时 Banner 内层的视差偏移。 */
export function animateBannerInnerCompensation(
  activeAnimations: Animation[],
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
