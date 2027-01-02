/** 页内锚点只移动滚动位置，查询参数仍区分不同页面。 */
export function currentPageUrl(): string {
  return location.href.split("#", 1)[0]!;
}
/**
 * 归一化同源来源路径（与 Umami 官方 script.js 的 referrer 处理规则一致）
 */
export function normalizeSameOriginReferrer(referrer: string, origin: string): string {
  if (!referrer) return "";
  if (referrer === origin || referrer.startsWith(`${origin}/`)) {
    return referrer.slice(origin.length);
  }
  return referrer;
}
