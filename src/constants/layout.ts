/**
 * 全局布局尺寸与主题模式常量
 *
 * Why: 所有页面骨架、过渡协调器与样式共享同一套尺寸源（75rem 主宽、35vh/65vh Banner），
 * 避免魔法数字散落在布局模板与客户端脚本中。
 */

export const PAGE_SIZE = 8;

export const LIGHT_MODE = "light" as const;
export const DARK_MODE = "dark" as const;
export const AUTO_MODE = "auto" as const;
export const DEFAULT_THEME = AUTO_MODE;

/** 非首页顶部 Banner 高度（单位：vh） */
export const BANNER_HEIGHT = 35;

/** 首页顶部 Banner 额外延展高度（单位：vh） */
export const BANNER_HEIGHT_EXTEND = 30;

/** 首页顶部 Banner 总高度（单位：vh） */
export const BANNER_HEIGHT_HOME = BANNER_HEIGHT + BANNER_HEIGHT_EXTEND;

/**
 * Banner 高度计算的等效视口高度上限（单位：px）
 *
 * Why: Lighthouse 全页截图（FullPageScreenshot）、长截图扩展与 4K 竖屏会将 `window.innerHeight`
 * 临时或长期拉升至 3000~4000px；若 Banner 与主内容下推采用无上限纯 `vh`，Banner 会瞬间膨胀至 2000px+
 * 导致构图剧烈放大跳变并把首屏正文踢出视野。封顶在 1000px 可保证常规桌面与移动端零变化，极端高屏优雅封顶在 650px。
 */
export const BANNER_MAX_VIEWPORT_HEIGHT_PX = 1000;

/** 非首页顶部 Banner 高度上限（单位：px，对应 1000px 视口的 35vh） */
export const BANNER_MAX_HEIGHT_PX = Math.round(BANNER_MAX_VIEWPORT_HEIGHT_PX * (BANNER_HEIGHT / 100));

/** 首页顶部 Banner 额外延展高度上限（单位：px，4px 整数倍对齐，对应 1000px 视口的 30vh） */
export const BANNER_MAX_EXTEND_PX = Math.floor((BANNER_MAX_VIEWPORT_HEIGHT_PX * (BANNER_HEIGHT_EXTEND / 100)) / 4) * 4;

/** 首页顶部 Banner 总高度上限（单位：px） */
export const BANNER_MAX_HEIGHT_HOME_PX = BANNER_MAX_HEIGHT_PX + BANNER_MAX_EXTEND_PX;

/** 计算非首页顶部 Banner 实际高度（px，与 CSS `min(35vh, 350px)` 同源） */
export function getBannerBaseHeightPx(innerHeight: number): number {
  return Math.min(Math.max(0, innerHeight) * (BANNER_HEIGHT / 100), BANNER_MAX_HEIGHT_PX);
}

/** 计算首页顶部 Banner 额外延展高度（px，4px 整数倍对齐防字体模糊并受上限钳制） */
export function getBannerExtendOffsetPx(innerHeight: number): number {
  const raw = Math.floor(Math.max(0, innerHeight) * (BANNER_HEIGHT_EXTEND / 100));
  const aligned = raw - (raw % 4);
  return Math.min(aligned, BANNER_MAX_EXTEND_PX);
}

/** 主内容卡片向上覆盖 Banner 的高度（单位：rem） */
export const MAIN_PANEL_OVERLAPS_BANNER_HEIGHT = 3.5;

/** 页面主容器最大宽度（单位：rem） */
export const PAGE_WIDTH = 75;

/** 导航栏高度（单位：px） */
export const NAVBAR_HEIGHT_PX = 72;

/** 桌面端布局断点（单位：px，对应 Tailwind lg） */
export const DESKTOP_BREAKPOINT_PX = 1024;
