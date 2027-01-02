import { getBannerExtendOffsetPx } from "@config/appearance/layout";
/** 同步当前或待切入页面的 Banner 扩展高度。 */
export function updateBannerExtendOffset(targetDoc: Document = document): void {
  const offset = getBannerExtendOffsetPx(window.innerHeight);
  targetDoc.documentElement.style.setProperty("--banner-height-extend", `${offset}px`);
}

/** 清除初次入场的隐藏状态。 */
export function revealBanner(): void {
  const banner = document.getElementById("banner");
  if (banner) {
    banner.classList.remove("opacity-0", "scale-105");
  }
}
