import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Route } from "@playwright/test";

type Headers = Record<string, string>;
interface Payload {
  status: number;
  headers: Headers;
  body: Buffer;
}
interface Meta {
  status: number;
  headers: Headers;
  until: number;
  digest: string;
}
const hash = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
const maxSize = 16 * 1024 * 1024;
const chunk = 512 * 1024;
export const mediaDir = process.env.E2E_MEDIA_DIR || path.join(os.homedir(), ".cache/rainafter-blog/e2e-media/v3");

/** 限制开放区间，避免 route.fetch 必须缓冲整片后才能交付首帧，并抑制视频尾部过度预取。 */
export function boundedRange(range: string) {
  const match = /^bytes=(\d+)-$/.exec(range);
  return match ? range + (Number(match[1]) + (match[1] === "0" ? chunk : 2 * chunk) - 1) : range;
}

/** 校验服务器返回的区间和实体长度，防止把截断内容写入缓存。 */
export function checkRange(range: string, p: Payload) {
  if (p.status !== 206) return;
  const req = /^bytes=(\d*)-(\d*)$/.exec(range);
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(p.headers["content-range"] ?? "");
  if (!req || !m) throw Error("缺少有效的 Content-Range");
  const [, a, b, size] = m.map(Number) as [number, number, number, number];
  const start = req[1] ? Number(req[1]) : Math.max(0, size - Number(req[2]));
  const end = req[1] && req[2] ? Math.min(size - 1, Number(req[2])) : size - 1;
  if (a !== start || b > end || b < a || b >= size || p.body.length !== b - a + 1) throw Error("视频区间或长度不匹配");
}

function read(key: string) {
  try {
    const meta: Meta = JSON.parse(fs.readFileSync(key + ".json", "utf8"));
    const body = fs.readFileSync(key + ".bin");
    if (meta.digest === hash(body)) return { ...meta, body };
  } catch {
    // 首次访问或缓存已损坏时重新请求
  }
  return undefined;
}

/** 公共资源仅按服务端明确声明的有效期复用，拒绝私有响应及内容协商变体。 */
export function lifetime(headers: Headers) {
  const cc = headers["cache-control"] ?? "";
  if (/no-store|private/i.test(cc) || headers.vary || headers["set-cookie"]) return -1;
  if (/no-cache/i.test(cc)) return 0;
  const seconds = Number(/(?:^|,\s*)max-age=(\d+)/i.exec(cc)?.[1] ?? 0);
  return Math.max(0, seconds - Number(headers.age || 0)) * 1000;
}

function save(key: string, p: Payload) {
  const ttl = lifetime(p.headers);
  if (ttl < 0 || ![200, 206].includes(p.status) || !p.body.length || p.body.length > maxSize) {
    fs.rmSync(key + ".json", { force: true });
    fs.rmSync(key + ".bin", { force: true });
    return;
  }
  const meta: Meta = { status: p.status, headers: p.headers, digest: hash(p.body), until: Date.now() + ttl };
  const temp = key + randomUUID();
  try {
    fs.writeFileSync(temp, p.body);
    fs.renameSync(temp, key + ".bin");
    fs.writeFileSync(temp, JSON.stringify(meta));
    fs.renameSync(temp, key + ".json");
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** 每次启动前统一回收旧条目，避免 worker 并发清理正在读取的文件。 */
export function prune(dir = mediaDir, budget = 256 * 1024 * 1024) {
  if (!fs.existsSync(dir)) return;
  let used = 0;
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^[a-f0-9]{64}\.bin$/.test(f))
    .map((f) => ({ f: path.join(dir, f), stat: fs.statSync(path.join(dir, f)) }));
  for (const { f, stat } of files.toSorted((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)) {
    if (used + stat.size <= budget) {
      used += stat.size;
      continue;
    }
    fs.rmSync(f, { force: true });
    fs.rmSync(f.slice(0, -4) + ".json", { force: true });
  }
}

/** 相同 URL 与字节区间跨 worker 去重，缓存目录不可写时仍允许真实读取。 */
export async function fetchMedia(route: Route, record: (kind: string, bytes: number) => void, dir = mediaDir) {
  const req = route.request();
  const headers = await req.allHeaders();
  const range = boundedRange(headers.range ?? "");
  const key = path.join(dir, hash(JSON.stringify([req.url(), range, headers["if-range"] ?? ""])));
  let release: (() => void) | undefined;
  try {
    try {
      fs.mkdirSync(dir, { recursive: true });
      release = await acquire(key + ".lock", 40000);
      if (!release) record("lock-timeout", 0);
    } catch {
      record("cache-error", 0);
    }
    const cached = release ? read(key) : undefined;
    if (cached && cached.until > Date.now()) {
      record("hit", 0);
      return { status: cached.status, headers: cached.headers, body: cached.body };
    }
    const outgoing = { ...headers };
    if (range) outgoing.range = range;
    if (cached) {
      delete outgoing["if-none-match"];
      delete outgoing["if-modified-since"];
    }
    if (cached?.headers.etag) outgoing["if-none-match"] = cached.headers.etag;
    else if (cached?.headers["last-modified"]) outgoing["if-modified-since"] = cached.headers["last-modified"];
    const download = async () => {
      // 同一出口的 worker 共享发起时间槽，给浏览器直连与其他任务留出余量。
      if (release) {
        const free = await acquire(path.join(dir, ".slot"), 2000);
        if (free) {
          try {
            await delay(110);
          } finally {
            free();
          }
        } else record("slot-timeout", 0);
      }

      const response = await route.fetch({ headers: outgoing, timeout: 15000 });
      const body = await response.body();
      const status = response.status();
      record(status === 304 ? "validated" : cached ? "expired" : "miss", body.length);
      const h = response.headers();
      for (const name of ["content-encoding", "transfer-encoding", "content-length", "connection"]) delete h[name];
      await response.dispose();
      return { status, headers: h, body };
    };
    let p = await download();
    if (p.status === 567) {
      record("retry-567", 0);
      await delay(1500);
      p = await download();
    }
    if (p.status === 304 && cached)
      p = { status: cached.status, headers: { ...cached.headers, ...p.headers }, body: cached.body };
    checkRange(range, p);
    if (release)
      try {
        save(key, p);
      } catch {
        record("cache-error", 0);
      }
    return p;
  } finally {
    release?.();
  }
}

// 先放置唯一标识再原子改名。清理者只能删除自己观察到的标识，后来者的非空目录不会被替换。
function releaseOwner(lock: string, token: string) {
  try {
    fs.unlinkSync(path.join(lock, token));
    fs.rmdirSync(lock);
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}
/** 同目录原子竞争。超时显式交由调用方记录，避免阻塞无关请求。 */
export async function acquire(lock: string, ttl: number) {
  const token = randomUUID();
  const candidate = lock + "." + token;
  fs.mkdirSync(candidate);
  let acquired = false;
  try {
    fs.writeFileSync(path.join(candidate, token), "");
    const deadline = Date.now() + 35000;
    do {
      try {
        // 排队时间不计入新持有者的租期。
        const now = new Date();
        fs.utimesSync(path.join(candidate, token), now, now);
        fs.renameSync(candidate, lock);
        acquired = true;
        return () => releaseOwner(lock, token);
      } catch (err) {
        if (!["EEXIST", "ENOTEMPTY"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
      }
      try {
        const owner = fs.readdirSync(lock)[0];
        if (owner && Date.now() - fs.statSync(path.join(lock, owner)).mtimeMs > ttl) releaseOwner(lock, owner);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
      await delay(25);
    } while (Date.now() < deadline);
    return undefined;
  } finally {
    if (!acquired) fs.rmSync(candidate, { recursive: true, force: true });
  }
}
