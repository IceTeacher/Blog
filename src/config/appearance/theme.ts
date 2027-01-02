export type LightDarkMode = "light" | "dark" | "auto";

/** 全站主题模式及默认值，供模板和客户端共用。 */
export const LIGHT_MODE = "light" as const;
export const DARK_MODE = "dark" as const;
export const AUTO_MODE = "auto" as const;
export const DEFAULT_THEME = AUTO_MODE;

/** 无配置载体的页面也沿用站点色相。 */
export const DEFAULT_HUE = 250;

/** 默认色相与是否固定主题色。 */
export const themeColor = {
  hue: DEFAULT_HUE,
  fixed: false,
};
