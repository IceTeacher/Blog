/**
 * 静态产物预览服务器（供 Playwright E2E 与本地构建验收使用）
 *
 * Why: Astro 7 的 `astro preview` 在非 TTY 环境下会切换为后台守护进程模式，
 * 导致 Playwright `webServer` 判定进程提前退出；本脚本以极简原生 `node:http`
 * 在前台提供零延迟静态文件服务，并正确支持目录索引与 `404.html`。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";
import { redirectLegacyImage } from "../src/plugins/astro/image-paths.ts";

const DIST_DIR = path.resolve(process.cwd(), "dist");
const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: { host: { type: "string" }, port: { type: "string" } },
});
const HOST = values.host ?? (process.env.PREVIEW_HOST || "127.0.0.1");
const PORT = Number(values.port ?? (process.env.PREVIEW_PORT || "4321"));
const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".pf_fragment": "application/octet-stream",
  ".pf_index": "application/octet-stream",
  ".pf_meta": "application/octet-stream",
  ".pagefind": "application/octet-stream",
};

/**
 * 将请求 URL 安全映射至 dist 目录下的静态文件路径，防止路径穿越
 */
function resolveFilePath(reqPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const candidate = path.join(DIST_DIR, safePath);
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + path.sep)) return null;

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  const indexCandidate = path.join(candidate, "index.html");
  if (fs.existsSync(indexCandidate) && fs.statSync(indexCandidate).isFile()) {
    return indexCandidate;
  }
  return null;
}

const server = http.createServer((req, res) => {
  const pathname = req.url?.split("?", 1)[0] || "/";
  if (redirectLegacyImage(pathname, res)) return;
  const filePath = resolveFilePath(pathname);
  if (filePath) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const notFoundPage = path.join(DIST_DIR, "404.html");
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
  if (fs.existsSync(notFoundPage)) {
    fs.createReadStream(notFoundPage).pipe(res);
  } else {
    res.end("404 Not Found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[serve-dist] Listening on http://${HOST}:${PORT}/`);
});
