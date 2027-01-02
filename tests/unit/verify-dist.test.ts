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
  put("posts/example/index.html", '<link href="/_astro/text.css"><script src="/_astro/post.js"></script>');
  put("_astro/text.css", "@font-face{src:url(/_astro/poem.abc.woff2)}");
  assertDistAssets(dist);
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));
it.each([...assets, "pagefind/pagefind-worker.js"])("缺失 %s 时应阻止部署", (file) => {
  rmSync(path.join(dist, file));
  expect(() => assertDistAssets(dist)).toThrow(file);
});
it("阻止未指纹化的诗词字体引用", () => {
  put("_astro/text.css", "@font-face{src:url(/fonts/ChenYuluoyan.woff2)}");
  expect(() => assertDistAssets(dist)).toThrow("无指纹");
});
