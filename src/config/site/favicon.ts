export interface Favicon {
  src: string;
  theme?: "light" | "dark";
  sizes?: string;
}

/** 可按需替换图标列表，留空时使用下方的明暗自适应图标。 */
const customFavicons: Favicon[] = [];

/**
 * 默认亮/暗自适应 Favicon 配置（当 customFavicons 为空时启用）
 */
const defaultFavicons: Favicon[] = [
  { src: "/favicon/favicon-light-32.png", theme: "light", sizes: "32x32" },
  { src: "/favicon/favicon-light-128.png", theme: "light", sizes: "128x128" },
  { src: "/favicon/favicon-light-180.png", theme: "light", sizes: "180x180" },
  { src: "/favicon/favicon-light-192.png", theme: "light", sizes: "192x192" },
  { src: "/favicon/favicon-dark-32.png", theme: "dark", sizes: "32x32" },
  { src: "/favicon/favicon-dark-128.png", theme: "dark", sizes: "128x128" },
  { src: "/favicon/favicon-dark-180.png", theme: "dark", sizes: "180x180" },
  { src: "/favicon/favicon-dark-192.png", theme: "dark", sizes: "192x192" },
];

/** 所有页面统一使用的图标集合。 */
export const favicons = customFavicons.length > 0 ? customFavicons : defaultFavicons;
