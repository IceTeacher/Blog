/**
 * 零依赖轻量路径比较与拼接纯函数
 *
 * Why: 从 `url-utils.ts` 剥离以避免客户端核心入口 `router-bridge.ts` 仅因判断首页路径
 * 而间接拉入 `@i18n/i18nKey`（TS enum IIFE 不可 Tree-Shake）与整份多语言翻译字典。
 */

/**
 * 比较两个路径是否语义等价（忽略首尾斜杠与大小写）
 */
export function pathsEqual(path1: string, path2: string): boolean {
  const normalizedPath1 = path1.replace(/^\/|\/$/g, "").toLowerCase();
  const normalizedPath2 = path2.replace(/^\/|\/$/g, "").toLowerCase();
  return normalizedPath1 === normalizedPath2;
}

/**
 * 安全拼接 URL 片段并折叠连续斜杠
 */
export function joinUrl(...parts: string[]): string {
  const joined = parts.join("/");
  return joined.replace(/\/+/g, "/");
}

/**
 * 生成基于站点 BASE_URL 的站内路径
 */
export function url(path: string, baseUrl = import.meta.env.BASE_URL || "/"): string {
  return joinUrl("/", baseUrl, path);
}
