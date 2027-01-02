import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { init, parse } from "es-module-lexer";
import { expect, it } from "vitest";

await init;
const root = path.resolve("src");
const aliases = JSON.parse(fs.readFileSync("tsconfig.json", "utf8")).compilerOptions.paths as Record<string, string[]>;

// 使用 TS 的实际别名映射，先擦除类型，避免把 typeof import 和类型导入当成首屏代码。
function resolve(from: string, spec: string) {
  if (spec.startsWith(".")) return path.posix.join(path.posix.dirname(from), spec);
  for (const [key, values] of Object.entries(aliases)) {
    const prefix = key.slice(0, -1);
    if (spec.startsWith(prefix))
      return path
        .relative(root, path.resolve(values[0]!.replace("*", spec.slice(prefix.length))))
        .split(path.sep)
        .join("/");
  }
  return spec;
}

function inspect(entry: string, read: (id: string) => string) {
  const seen = new Set<string>();
  const pending = new Set<string>();
  const lazy = new Set<string>();
  function visit(id: string) {
    if (pending.has(id)) throw new Error("静态循环依赖 " + [...pending, id].join(" → "));
    if (seen.has(id)) return;
    seen.add(id);
    if (!/^(islands|config|modules|utils|i18n)\//.test(id) || path.extname(id)) return;
    pending.add(id);
    const [imports] = parse(stripTypeScriptTypes(read(id), { mode: "transform" }));
    for (const item of imports) {
      if (!("specifier" in item) || !item.specifier) continue;
      const target = resolve(id, item.specifier).replace(/\.ts$/, "");
      if (item.type !== "dynamic") visit(target);
      else lazy.add(target);
    }
    pending.delete(id);
  }
  visit(entry);
  return { seen, lazy };
}

it("路由入口的传递依赖必须保持轻量，文章过渡按需加载", () => {
  const { seen, lazy } = inspect("islands/runtime/router/bridge", (id) =>
    fs.readFileSync(path.join(root, id + ".ts"), "utf8"),
  );
  expect(
    [...seen].filter((id) =>
      /^(?:i18n\/|astro:content|node:|config\/(?!appearance\/(?:layout|theme)$)|utils\/url\/links|islands\/(?:transitions\/|search\/|media\/lightbox\/|theme\/hue\/|theme\/mode\/toggle)|photoswipe)/.test(
        id,
      ),
    ),
  ).toEqual([]);
  expect(lazy.has("islands/transitions/post/controller")).toBe(true);
});

it("相对路径和别名的间接静态导入均可检出，类型及延迟导入不计入", () => {
  const { seen, lazy } = inspect("islands/a", (id) =>
    id === "islands/a"
      ? 'import "./b"; import type { C } from "./c"; import("./d")'
      : id === "islands/b"
        ? 'export * from "@utils/url/links";'
        : "",
  );
  expect([...seen]).toEqual(["islands/a", "islands/b", "utils/url/links"]);
  expect([...lazy]).toEqual(["islands/d"]);
  expect(() => inspect("islands/a", () => 'import "./a";')).toThrow("静态循环依赖");
});

it("配置只能按职责目录导入，防止旧路径或聚合入口重新出现", () => {
  const files = [
    "astro.config.ts",
    ...["src", "scripts", "tests"].flatMap((dir) =>
      fs
        .readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.(?:ts|astro)$/.test(f))
        .map((f) => path.posix.join(dir, f)),
    ),
  ];
  const allowed = new Set(
    files.filter((file) =>
      /^src\/config\/(?:site|appearance|navigation|content)\/(?!index\.ts$)[\w-]+\.ts$/.test(file),
    ),
  );
  const invalid = files.filter((file) => file.startsWith("src/config/") && !allowed.has(file));
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(
      /(?:from\s*|import\s*\(?\s*)["']((?:@config|@\/config|(?:\.\.?\/)+(?:src\/)?config)(?:\/[^"']*)?)["']/g,
    )) {
      // 评论和统计模块各有自己的 ./config，只有解析到站点配置目录的导入才受约束。
      const resolved = spec!.startsWith("@")
        ? spec!.replace(/^@\/?config/, "src/config")
        : path.posix.join(path.posix.dirname(file), spec!);
      if (!/^src\/config(?:\/|$)/.test(resolved)) continue;
      if (!allowed.has(resolved.replace(/\.ts$/, "") + ".ts")) invalid.push(file + " → " + spec);
    }
  }
  expect(invalid).toEqual([]);
});
