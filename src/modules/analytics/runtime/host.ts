/**
 * 统计子系统客户端主机名门控纯函数（零服务端配置依赖）
 *
 * Why: 从 `config.ts` 剥离以避免客户端入口 `runtime/client.ts` 间接引入 `@config/site/metadata`
 * 与构建期 `resolveAnalyticsConfig()` 校验代码，防止站点配置与环境变量被打包进浏览器首屏。
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * 判断当前主机名是否为本地回环地址（用于隔离本地预览与 E2E 测试流量）
 */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOOPBACK_HOSTNAMES.has(normalized) || normalized.endsWith(".localhost");
}

/**
 * 判断当前主机环境下是否应启用统计上报（本地回环默认跳过，测试可通过标记显式开启）
 */
export function shouldRunAnalyticsOnHost(hostname: string, forceLocal = false): boolean {
  if (forceLocal) return true;
  return !isLoopbackHostname(hostname);
}
