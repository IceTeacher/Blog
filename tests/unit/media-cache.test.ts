import { afterEach, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Route } from "@playwright/test";
import { acquire, boundedRange, checkRange, fetchMedia, lifetime, prune } from "../helpers/media-cache";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "media-test-"));
let dir: string;
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});
function fixture() {
  dir = tmp();
  const calls: Record<string, string>[] = [];
  const route = {
    request: () => ({ url: () => "https://cdn.invalid/a.mp4", allHeaders: () => ({ range: "bytes=0-1023" }) }),
    fetch: async ({ headers }: { headers: Record<string, string> }) => {
      calls.push(headers);
      const validated = headers["if-none-match"] === "tag";
      return {
        status: () => (validated ? 304 : 206),
        headers: () => ({ "cache-control": "max-age=60", "content-range": "bytes 0-1023/5000", etag: "tag" }),
        body: () => Buffer.alloc(validated ? 0 : 1024),
        dispose: () => {},
      };
    },
  } as unknown as Route;
  return { calls, read: () => fetchMedia(route, () => {}, dir) };
}
it("并发区间去重，命中不再下载，损坏后重取并按预算淘汰", async () => {
  const { calls, read } = fixture();
  await Promise.all([read(), read(), read()]);
  expect(calls.map((c) => c.range)).toEqual(["bytes=0-1023"]);
  fs.writeFileSync(
    path.join(
      dir,
      fs.readdirSync(dir).find((f) => f.endsWith(".bin"))!,
    ),
    Buffer.alloc(1024, 1),
  );
  expect((await read()).body[0]).toBe(0);
  expect(calls).toHaveLength(2);
  prune(dir, 1);
  expect(fs.readdirSync(dir)).toEqual([]);
});
it("过期后携带 ETag，304 复用区间响应", async () => {
  const { calls, read } = fixture();
  await read();
  const f = path.join(
    dir,
    fs.readdirSync(dir).find((n) => n.endsWith(".json"))!,
  );
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), until: 0 }));
  expect((await read()).body.length).toBe(1024);
  expect(calls.at(-1)?.["if-none-match"]).toBe("tag");
});
it("拒绝错位与截断的区间，允许后缀和范围外响应", () => {
  const p = { status: 206, headers: { "content-range": "bytes 90-99/100" }, body: Buffer.alloc(10) };
  checkRange("bytes=-10", p);
  expect(() => checkRange("bytes=0-9", p)).toThrow();
  expect(() => checkRange("bytes=-10", { ...p, body: Buffer.alloc(2) })).toThrow();
  checkRange("bytes=200-", { ...p, status: 416 });
  expect(boundedRange("bytes=0-")).toBe("bytes=0-524287");
  expect(boundedRange("bytes=524288-")).toBe("bytes=524288-1572863");
  expect(boundedRange("bytes=0-1023")).toBe("bytes=0-1023");
});
it("拒绝私有和协商内容，扣除上游 Age", () => {
  for (const cc of ["private", "no-store"]) expect(lifetime({ "cache-control": cc })).toBe(-1);
  expect(lifetime({ vary: "Origin" })).toBe(-1);
  expect(lifetime({ "cache-control": "public, max-age=90", age: "80" })).toBe(10000);
});
it("过期持有者晚释放时保留接替者的锁", async () => {
  dir = tmp();
  const lock = path.join(dir, ".slot");
  const old = await acquire(lock, 2000);
  const token = path.join(lock, fs.readdirSync(lock)[0]!);
  fs.utimesSync(token, 0, 0);
  const next = await acquire(lock, 2000);
  const current = fs.readdirSync(lock);
  old!();
  expect(fs.readdirSync(lock)).toEqual(current);
  next!();
  expect(fs.existsSync(lock)).toBe(false);
});
