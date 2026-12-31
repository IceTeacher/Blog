/**
 * 将已完成构建的 dist/ 打包为 .edgeone/，供 `edgeone makers deploy .edgeone` 直传。
 *
 * Why:
 * 1. `edgeone makers deploy dist` 仅上传裸静态文件，不会携带由 `edgeone.json` 生成的 `.edgeone/routes.json`；
 * 2. 先删除旧 `.edgeone/` 再构建可防止 `makers generate-routes` 复用过期 `routes.json`；
 * 3. 本博客为纯静态站点，默认不存在 `.edgeone/edge-functions/index.js`，但若未来新增边缘函数仍会自动执行环境变量泄漏扫描。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  EDGEONE_BUILD_ARGS,
  REQUIRED_DIST_FILES,
  assertEdgeoneHeaders,
  assertEdgeoneRoutes,
  edgeoneChildEnv,
  findLeakedEnv,
  type EdgeoneHeaderRule,
} from "./edgeone.ts";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const at = (...segments: string[]) => path.join(rootDir, ...segments);
const verifyOnly = process.argv.includes("--verify-only");

for (const relPath of REQUIRED_DIST_FILES) {
  if (!existsSync(at("dist", relPath))) {
    throw new Error(`dist/${relPath} 缺失，请先运行 pnpm run build 或 pnpm run build:e2e`);
  }
}

const edgeoneConfigPath = at("edgeone.json");
if (!existsSync(edgeoneConfigPath)) {
  throw new Error("缺少仓库根目录 edgeone.json 配置文件");
}
const edgeoneConfig = JSON.parse(readFileSync(edgeoneConfigPath, "utf8")) as {
  installCommand?: string;
  buildCommand?: string;
  outputDirectory?: string;
  headers?: EdgeoneHeaderRule[];
};
if (
  edgeoneConfig.installCommand !== "true" ||
  edgeoneConfig.buildCommand !== "true" ||
  edgeoneConfig.outputDirectory !== "dist"
) {
  throw new Error("edgeone.json 静态直传配置异常：installCommand/buildCommand 必须为 true 且 outputDirectory 为 dist");
}
assertEdgeoneHeaders(edgeoneConfig.headers);

if (verifyOnly) {
  console.log("[package:edgeone] --verify-only 契约校验通过：dist/ 核心产物与 edgeone.json 缓存头均符合要求。");
  process.exit(0);
}

const cli = at("node_modules", ".bin", process.platform === "win32" ? "edgeone.cmd" : "edgeone");

if (!existsSync(cli)) {
  throw new Error("未找到本地 edgeone CLI，请先执行 pnpm install");
}

for (const envFile of [".env", ".env.local"]) {
  if (existsSync(at(envFile))) {
    throw new Error(`检测到 ${envFile}，打包前请先移走以免本地变量进入 EdgeOne 构建上下文`);
  }
}

const env = edgeoneChildEnv(process.env);
rmSync(at(".edgeone"), { recursive: true, force: true });

for (const args of [EDGEONE_BUILD_ARGS, ["makers", "generate-routes"] as const]) {
  const result = spawnSync(cli, [...args], { cwd: rootDir, stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const routesPath = at(".edgeone", "routes.json");
if (!existsSync(routesPath)) {
  throw new Error("EdgeOne 打包未生成 .edgeone/routes.json");
}
assertEdgeoneRoutes(JSON.parse(readFileSync(routesPath, "utf8")));

for (const relPath of REQUIRED_DIST_FILES) {
  if (!existsSync(at(".edgeone", "assets", relPath))) {
    throw new Error(`.edgeone/assets/${relPath} 缺失，静态产物未完整同步`);
  }
}

const edgeBundlePath = at(".edgeone", "edge-functions", "index.js");
if (existsSync(edgeBundlePath)) {
  const leaked = findLeakedEnv(readFileSync(edgeBundlePath, "utf8"), process.env, env);
  if (leaked.length > 0) {
    rmSync(at(".edgeone"), { recursive: true, force: true });
    throw new Error(`边缘函数包含有父进程环境变量的值，已删除 .edgeone：${leaked.join(", ")}`);
  }
}

console.log("[package:edgeone] EdgeOne 上传目录已生成并校验通过：.edgeone/");
