import { mediaDir } from "../tests/helpers/media-cache.ts";
/**
 * 通过 BrowserBox Docker 容器运行全三内核（Chromium / Firefox / WebKit）测试
 *
 * Why:
 * 1. Arch Linux 等滚动发行版宿主机缺少 Ubuntu 24.04 ICU74 动态库导致 Playwright WebKit 无法裸跑；
 * 2. 统一在 `ghcr.io/rainafter-labs/browserbox(-full)` 容器中运行，确保本机与 GitHub Actions CI
 *    拥有完全一致的 Ubuntu 24.04、三内核二进制与中英文字体栈，并支持 `FONT_PROFILE=windows|macos|linux`。
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const pkgJsonPath = path.join(rootDir, "node_modules/playwright/package.json");

function getLockedPlaywrightVersion(): string {
  const raw = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as { version?: string };
  if (!raw.version) {
    throw new Error("无法从 node_modules/playwright/package.json 解析 Playwright 版本");
  }
  return raw.version;
}

function hasLocalDockerImage(ref: string): boolean {
  try {
    execFileSync("docker", ["image", "inspect", ref], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const rawArgs = process.argv.slice(2);
let fontProfile = process.env.FONT_PROFILE || "default";
let runBrowserUnit = false;
const passthroughArgs: string[] = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i]!;
  if (arg === "--" && i === 0) {
    // Why: pnpm 11 执行 `pnpm run test:e2e -- --profile windows` 时会保留首项 `--`，忽略后再解析脚本自身参数
    continue;
  }
  if (arg === "--profile" && rawArgs[i + 1]) {
    fontProfile = rawArgs[++i]!;
  } else if (arg === "--browser-unit") {
    runBrowserUnit = true;
  } else if (arg === "--") {
    passthroughArgs.push(...rawArgs.slice(i + 1));
    break;
  } else {
    passthroughArgs.push(arg);
  }
}

const pwVersion = getLockedPlaywrightVersion();
const tag = `v${pwVersion}-noble`;
const fullRef = `ghcr.io/rainafter-labs/browserbox-full:${tag}`;
const baseRef = `ghcr.io/rainafter-labs/browserbox:${tag}`;
const image = process.env.BROWSERBOX_IMAGE || (hasLocalDockerImage(fullRef) ? fullRef : baseRef);

const uid = typeof process.getuid === "function" ? String(process.getuid()) : "1000";
const gid = typeof process.getgid === "function" ? String(process.getgid()) : "1000";

const innerCmd = runBrowserUnit
  ? ["pnpm", "run", "test:browser", ...passthroughArgs]
  : ["node", "scripts/run-e2e.ts", "test", ...passthroughArgs];

console.log(`[browserbox] image=${image} profile=${fontProfile} cmd="${innerCmd.join(" ")}"`);

fs.mkdirSync(mediaDir, { recursive: true });
const result = spawnSync(
  "docker",
  [
    "run",
    "--rm",
    "--init",
    "-v",
    `${mediaDir}:/tmp/blog-media`,
    "-e",
    "E2E_MEDIA_DIR=/tmp/blog-media",
    "-e",
    `E2E_LIVE=${process.env.E2E_LIVE ?? ""}`,
    "--ipc=host",
    "-e",
    `HOST_UID=${uid}`,
    "-e",
    `HOST_GID=${gid}`,
    "-e",
    `FONT_PROFILE=${fontProfile}`,

    "-e",
    "pnpm_config_verify_deps_before_run=false",
    "-e",
    `CI=${process.env.CI ?? ""}`,
    "-v",
    `${rootDir}:/work`,
    "-w",
    "/work",
    image,
    ...innerCmd,
  ],
  { stdio: "inherit" },
);

if (result.error) {
  console.error("BrowserBox 启动失败，请检查 Docker 和镜像配置。");
  throw result.error;
}
process.exit(result.status ?? 1);
