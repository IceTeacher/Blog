/**
 * EdgeOne 部署失败后的无令牌 API 连通性诊断脚本
 *
 * Why: 仅发送只读无鉴权探针（绝不读取或透传 EDGEONE_API_TOKEN），用于在 CI 部署失败时记录
 * 中国站/国际站 API 的真实 HTTP 状态码、耗时与 `eo-log-uuid`，精准区分海外回源 522 与令牌失效。
 */
import { existsSync, readFileSync } from "node:fs";
import { EDGEONE_API_ENDPOINTS, type EdgeoneEndpointProbe, diagnoseEdgeoneDeployFailure } from "./edgeone.ts";

function parseLogPath(argv: readonly string[]): string | undefined {
  const index = argv.indexOf("--log");
  if (index === -1) return undefined;
  return argv[index + 1];
}

async function probeEndpoint(
  region: (typeof EDGEONE_API_ENDPOINTS)[number]["region"],
  url: string,
): Promise<EdgeoneEndpointProbe> {
  const startedAt = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Action: "DescribePagesProjects", PageNumber: 1, PageSize: 10 }),
      signal: AbortSignal.timeout(10_000),
    });
    const logUuid = response.headers.get("eo-log-uuid") ?? undefined;
    return {
      region,
      url,
      status: response.status,
      elapsedMs: Date.now() - startedAt,
      ...(logUuid ? { logUuid } : {}),
    };
  } catch (error) {
    return {
      region,
      url,
      status: null,
      elapsedMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const logPath = parseLogPath(process.argv.slice(2));
const cliLog = logPath && existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
const probes = await Promise.all(EDGEONE_API_ENDPOINTS.map((item) => probeEndpoint(item.region, item.url)));

for (const line of diagnoseEdgeoneDeployFailure(probes, cliLog)) {
  console.error(line);
}
