import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { publicImageFiles, poemRedirects } from "../../src/plugins/astro/image-paths.ts";

/** 用内容定位改名或挪到深层目录的重复原图。 */
function images(root: string) {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(file))
    .map((file) => {
      const name = path.join(root, file);
      return [createHash("sha256").update(readFileSync(name)).digest("hex"), name] as const;
    });
}

it("public 不再维护构建期图片的相同副本", () => {
  const sources = new Map(images("src/assets/images"));
  const duplicates = images("public")
    .filter(([hash]) => sources.has(hash))
    .map(([hash, file]) => [file, sources.get(hash)]);
  expect(duplicates).toEqual([]);
});

it("历史图片地址仅由构建或部署规则提供，防止 public 中的旧图优先命中", () => {
  for (const name of [...publicImageFiles.keys(), ...poemRedirects.map((rule) => rule.source)]) {
    expect(existsSync(path.join("public", name)), name).toBe(false);
  }
});
