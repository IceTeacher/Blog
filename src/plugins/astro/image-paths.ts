import type { ServerResponse } from "node:http";
import { DEFAULT_BANNER_URL } from "../../config/appearance/banner.ts";

/** 永久外链共用一份源图，路径相对于 src/assets/images。 */
export const publicImageFiles: ReadonlyMap<string, string> = new Map([
  [DEFAULT_BANNER_URL, "banner.jpg"],
  ["/images/emails/fuwari/banner.jpg", "banner.jpg"],
  ["/poem-card/light.webp", "poem-card/light.webp"],
  ["/poem-card/dark.webp", "poem-card/dark.webp"],
]);

/** 旧 JPG 需要显式跳转，避免扩展名、响应类型与实际编码不一致。 */
export const poemRedirects = [...publicImageFiles.keys()]
  .filter((path) => path.startsWith("/poem-card/"))
  .map((destination) => ({ source: destination.replace(/\.webp$/, ".jpg"), destination, statusCode: 301 }));

/** 开发和静态预览服务器均按部署时校验的规则处理历史图片。 */
export function redirectLegacyImage(pathname: string, response: ServerResponse): boolean {
  const redirect = poemRedirects.find((rule) => rule.source === pathname);
  if (!redirect) return false;
  response.writeHead(redirect.statusCode, { Location: redirect.destination }).end();
  return true;
}
