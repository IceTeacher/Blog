import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { assertDistAssets } from "../../scripts/verify-dist.ts";
import { REQUIRED_DIST_FILES } from "../../scripts/edgeone.ts";

let dist: string;
const assets = [
  "pagefind/wasm.unknown.pagefind",
  "pagefind/pagefind.zh_1.pf_meta",
  "_astro/post.js",
  "_astro/lazy.js",
  "_astro/chunk.js",
  "_astro/text.ttf",
  "_astro/background.avif",
  "_astro/wide.avif",
  "_astro/preview.webp",
  "_astro/text.css",
  "_astro/poem.abc.woff2",
];
function put(file: string, body: string) {
  mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
  writeFileSync(path.join(dist, file), body);
}
beforeEach(() => {
  dist = mkdtempSync(path.join(os.tmpdir(), "blog-dist-"));
  for (const asset of [...REQUIRED_DIST_FILES, ...assets]) put(asset, "ok");
  put(
    "pagefind/pagefind-entry.json",
    JSON.stringify({ languages: { zh: { page_count: 1, hash: "zh_1", wasm: null } } }),
  );
  put(
    "posts/example/index.html",
    '<link href="/_astro/text.css"><script src="/_astro/post.js"></script><source srcset="/_astro/preview.webp 400w, /_astro/wide.avif?v=1 1200w">',
  );
  put("_astro/post.js", 'import "./chunk.js"; import("./lazy.js");');
  put(
    "index.html",
    '<style>@font-face{src:url("/_astro/text.ttf")}body{background:url(/_astro/background.avif)}</style>',
  );
  put("_astro/text.css", "@font-face{src:url(/_astro/poem.abc.woff2)}");
  assertDistAssets(dist);
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));
it.each([...assets, "pagefind/pagefind-worker.js"])("缺失 %s 时应阻止部署", (file) => {
  rmSync(path.join(dist, file));
  expect(() => assertDistAssets(dist)).toThrow(file);
});
it("文章示例中的旧图片地址不应生成全站样式", () => {
  put("_astro/text.css", ".demo{background-image:url('/poem-card/dark.jpg')}");
  expect(() => assertDistAssets(dist)).toThrow("诗词背景");
});
it("阻止未指纹化的诗词字体引用", () => {
  put("_astro/text.css", "@font-face{src:url(/fonts/ChenYuluoyan.woff2)}");
  expect(() => assertDistAssets(dist)).toThrow("无指纹");
});

it("发现内联样式中的无指纹诗词字体", () => {
  put("index.html", "<style>@font-face{src:url(/fonts/ChenYuluoyan.woff2)}</style>");
  expect(() => assertDistAssets(dist)).toThrow("无指纹");
});
it("拒绝零字节文件及空索引清单", () => {
  put("_astro/chunk.js", "");
  expect(() => assertDistAssets(dist)).toThrow("为空");
  put("_astro/chunk.js", "ok");
  put("pagefind/pagefind-entry.json", '{"languages":{}}');
  expect(() => assertDistAssets(dist)).toThrow("缺少语言索引");
});

it("拒绝类型错误的索引页数", () => {
  put("pagefind/pagefind-entry.json", JSON.stringify({ languages: { zh: { page_count: "1", hash: "zh_1" } } }));
  expect(() => assertDistAssets(dist)).toThrow("索引无效");
});
