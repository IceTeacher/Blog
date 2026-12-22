import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { copyLibFiles, libDirPath } from "@qwik.dev/partytown/utils";
import type { AstroIntegration } from "astro";

/**
 * Partytown 运行时静态资源默认挂载前缀
 */
export const PARTYTOWN_LIB_PATH = "/~partytown/";

/**
 * 一级轻量 Partytown Astro 集成配置
 */
export interface PartytownPluginOptions {
  /** 同源静态资源挂载前缀（必须以 `/` 开头和结尾，默认 `/~partytown/`） */
  lib?: string;
  /** 是否同时复制 `debug/` 调试目录（默认 `false`） */
  debug?: boolean;
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function normalizeLibPath(rawPath: string = PARTYTOWN_LIB_PATH): string {
  const withLeading = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/**
 * 兼容原地壳层换页的 Partytown Astro 集成插件
 *
 * Why: 不直接依赖 `@astrojs/partytown`，因为该包装层内置硬编码的 `astro:before-swap` 钩子
 * `e.newDocument.body.append(r)` 会把沙箱 iframe 移入即将被丢弃的 `newDocument.body`；
 * 在本站 `router-bridge.ts` 原地保留活文档 `<body>` 的架构下，首次切页即会杀死 Web Worker。
 * 本插件仅负责开发态静态资源中间件与构建期产物复制，沙箱 iframe 的保活统一交由
 * `src/modules/analytics/client.ts` 按是否原地换页精确处理。
 */
export function createPartytownIntegration(options: PartytownPluginOptions = {}): AstroIntegration {
  const libPath = normalizeLibPath(options.lib);
  const copyDebug = options.debug ?? false;
  // Why: 始终指向包内 `lib/` 根目录，确保开发态即使启用 debug 子路径（/~partytown/debug/*）也可命中
  const sourceLibDir = path.resolve(libDirPath({ debugDir: false }));

  return {
    name: "rainafter-partytown",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
          const reqUrl = (req.url ?? "").split("?")[0] ?? "";
          if (!reqUrl.startsWith(libPath)) {
            next();
            return;
          }

          let relativeFile = "";
          try {
            relativeFile = decodeURIComponent(reqUrl.slice(libPath.length));
          } catch {
            next();
            return;
          }

          if (!relativeFile || relativeFile.endsWith("/")) {
            next();
            return;
          }

          const resolvedFile = path.resolve(sourceLibDir, relativeFile);
          if (!resolvedFile.startsWith(`${sourceLibDir}${path.sep}`)) {
            next();
            return;
          }

          if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
            next();
            return;
          }

          const ext = path.extname(resolvedFile).toLowerCase();
          res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
          res.setHeader("Cache-Control", "no-cache");
          fs.createReadStream(resolvedFile).pipe(res);
        });
      },
      "astro:build:done": async ({ dir }) => {
        const relativeOutDir = libPath.replace(/^\/+/, "");
        const targetDir = fileURLToPath(new URL(relativeOutDir, dir));
        await copyLibFiles(targetDir, { debugDir: copyDebug });
      },
    },
  };
}
