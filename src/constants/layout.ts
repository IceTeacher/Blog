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

/** 主内容卡片向上覆盖 Banner 的高度（单位：rem） */
export const MAIN_PANEL_OVERLAPS_BANNER_HEIGHT = 3.5;

/** 页面主容器最大宽度（单位：rem） */
export const PAGE_WIDTH = 75;

/** 导航栏高度（单位：px） */
export const NAVBAR_HEIGHT_PX = 72;

/** 桌面端布局断点（单位：px，对应 Tailwind lg） */
export const DESKTOP_BREAKPOINT_PX = 1024;
