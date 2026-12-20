/**
 * Tailwind CSS v4 规范类名门禁与自动修复脚本
 *
 * Why: Tailwind CSS v4 语言服务（suggestCanonicalClasses）会对 `bg-[var(--card-bg)]`、
 * `!hidden`、`h-[3.75rem]`、`overflow-ellipsis` 等非规范类名发出编辑器警告，
 * 但 oxlint 与 oxfmt 均不覆盖此类语义归一化规则。本脚本直接加载项目真实的 Tailwind v4
 * DesignSystem（`src/styles/global.css`），调用官方 `canonicalizeCandidates` 引擎进行校验与修复。
 *
 * 用法：
 * - 检查模式（CI / pre-commit）：`node scripts/check-tailwind-canonical.ts`
 * - 自动修复模式：`node scripts/check-tailwind-canonical.ts --fix`
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { __unstable__loadDesignSystem } from "tailwindcss";

interface ClassSpan {
  /** 类名字符串内容在源码中的起始偏移（不含引号） */
  start: number;
  /** 类名字符串内容在源码中的结束偏移（不含引号） */
  end: number;
}

interface CanonicalViolation {
  file: string;
  line: number;
  original: string;
  canonical: string;
}

const ROOT_DIR = process.cwd();
const SRC_DIR = path.join(ROOT_DIR, "src");
const ENTRY_CSS = path.join(SRC_DIR, "styles/global.css");
const FIX_MODE = process.argv.includes("--fix");
const TARGET_EXTS = new Set([".astro", ".ts", ".css"]);
const IGNORED_DIRS = new Set(["content", "assets", "node_modules", "dist"]);

type DesignSystem = Awaited<ReturnType<typeof __unstable__loadDesignSystem>>;

/**
 * 加载绑定了项目 `src/styles/global.css` 的 Tailwind CSS v4 DesignSystem
 */
async function loadProjectDesignSystem(): Promise<DesignSystem> {
  const cssContent = await fs.readFile(ENTRY_CSS, "utf8");
  const entryBase = path.dirname(ENTRY_CSS);

  return __unstable__loadDesignSystem(cssContent, {
    base: entryBase,
    from: ENTRY_CSS,
    loadStylesheet: async (id: string, base: string) => {
      const req = createRequire(path.join(base, "_resolver.js"));
      const resolvedPath =
        id === "tailwindcss"
          ? req.resolve("tailwindcss/index.css")
          : id.startsWith(".")
            ? path.resolve(base, id)
            : req.resolve(id);
      const content = await fs.readFile(resolvedPath, "utf8");
      return {
        path: resolvedPath,
        base: path.dirname(resolvedPath),
        content,
      };
    },
    loadModule: async (id: string, base: string) => {
      const req = createRequire(path.join(base, "_resolver.js"));
      const resolvedPath = id.startsWith(".") ? path.resolve(base, id) : req.resolve(id);
      const mod = (await import(pathToFileURL(resolvedPath).href)) as { default?: unknown };
      return {
        path: resolvedPath,
        base: path.dirname(resolvedPath),
        module: (mod.default ?? mod) as never,
      };
    },
  });
}

async function collectTargetFiles(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTargetFiles(fullPath)));
    } else if (TARGET_EXTS.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files.toSorted();
}

/**
 * 提取平衡大括号代码块 `{ ... }` 的内部区间（跳过引号字符串内部的大括号）
 */
function findBalancedBraceEnd(source: string, openBraceIdx: number): number {
  let depth = 0;
  let quote: string | null = null;

  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i];
    const prev = i > 0 ? source[i - 1] : "";
    if (quote) {
      if (ch === quote && prev !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 从一段 JS/TS 表达式源码（如 `class:list={...}` 或 `classList.add(...)`）中提取全部静态字符串字面量区间
 */
function extractStringLiteralSpans(source: string, rangeStart: number, rangeEnd: number): ClassSpan[] {
  const spans: ClassSpan[] = [];
  const slice = source.slice(rangeStart, rangeEnd);
  const literalRegex = /"([^"\\\r\n]*)"|'([^'\\\r\n]*)'|`([^`$\\\r\n]*)`/g;

  for (const match of slice.matchAll(literalRegex)) {
    if (match.index === undefined) continue;
    const start = rangeStart + match.index + 1;
    const end = start + (match[0].length - 2);
    if (end > start) spans.push({ start, end });
  }
  return spans;
}

/**
 * 提取源码中承载 Tailwind 类名的全部文本区间（不触碰 URL、正文与普通业务字符串）
 */
function collectClassSpans(source: string, ext: string): ClassSpan[] {
  if (ext === ".css") {
    const spans: ClassSpan[] = [];
    for (const match of source.matchAll(/@apply\s+([^;{}]+);/g)) {
      if (match.index === undefined || !match[1]) continue;
      const prefixLen = match[0].indexOf(match[1]);
      const start = match.index + prefixLen;
      spans.push({ start, end: start + match[1].length });
    }
    return spans;
  }

  const rawSpans: ClassSpan[] = [];

  // 1. HTML / JSX 静态 class="...": 排除 class:list
  for (const match of source.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    if (match.index === undefined) continue;
    const quoteIdx = source.indexOf(match[1] !== undefined ? '"' : "'", match.index);
    const body = match[1] ?? match[2] ?? "";
    rawSpans.push({ start: quoteIdx + 1, end: quoteIdx + 1 + body.length });
  }

  // 2. Astro 动态 class={...} 与 class:list={...}
  for (const match of source.matchAll(/\bclass(?::list)?\s*=\s*\{/g)) {
    if (match.index === undefined) continue;
    const openBraceIdx = match.index + match[0].length - 1;
    const closeBraceIdx = findBalancedBraceEnd(source, openBraceIdx);
    if (closeBraceIdx > openBraceIdx) {
      rawSpans.push(...extractStringLiteralSpans(source, openBraceIdx + 1, closeBraceIdx));
    }
  }

  // 3. TS / Frontmatter 中的 className、hastscript `{ class: "..." }`、`*Class = "..."` 与 `classList.*(...)`
  for (const match of source.matchAll(
    /(?:\b(?:className|[A-Za-z0-9_]*[Cc]lass(?:es)?)\s*=\s*|\bclass(?:Name)?\s*:\s*)(?:"([^"\r\n]*)"|'([^'\r\n]*)')/g,
  )) {
    if (match.index === undefined) continue;
    const quoteChar = match[1] !== undefined ? '"' : "'";
    const quoteIdx = source.lastIndexOf(quoteChar, match.index + match[0].length - 2);
    const body = match[1] ?? match[2] ?? "";
    rawSpans.push({ start: quoteIdx + 1, end: quoteIdx + 1 + body.length });
  }

  for (const match of source.matchAll(/\.classList\.(?:add|remove|toggle)\(([^)]*)\)/g)) {
    if (match.index === undefined || !match[1]) continue;
    const innerStart = match.index + match[0].indexOf("(") + 1;
    rawSpans.push(...extractStringLiteralSpans(source, innerStart, innerStart + match[1].length));
  }

  // 去重并按位置升序排列，过滤重叠区间
  const sorted = rawSpans.toSorted((a, b) => a.start - b.start || b.end - a.end);
  const deduped: ClassSpan[] = [];
  for (const span of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && span.start < prev.end) continue;
    deduped.push(span);
  }
  return deduped;
}

function countLineAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

const designSystem = await loadProjectDesignSystem();
const canonicalCache = new Map<string, string>();

function getCanonicalToken(token: string): string {
  const cached = canonicalCache.get(token);
  if (cached !== undefined) return cached;

  if (designSystem.parseCandidate(token).length === 0) {
    canonicalCache.set(token, token);
    return token;
  }

  const canonical = designSystem.canonicalizeCandidates([token], { rem: 16 })[0] ?? token;
  canonicalCache.set(token, canonical);
  return canonical;
}

const files = await collectTargetFiles(SRC_DIR);
const violations: CanonicalViolation[] = [];
let fixedFilesCount = 0;

for (const file of files) {
  const source = await fs.readFile(file, "utf8");
  const spans = collectClassSpans(source, path.extname(file));
  if (spans.length === 0) continue;

  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  const relFile = path.relative(ROOT_DIR, file);

  for (const span of spans) {
    const segment = source.slice(span.start, span.end);
    for (const tokenMatch of segment.matchAll(/\S+/g)) {
      if (tokenMatch.index === undefined) continue;
      const token = tokenMatch[0];
      const canonical = getCanonicalToken(token);
      if (canonical !== token) {
        const absStart = span.start + tokenMatch.index;
        violations.push({
          file: relFile,
          line: countLineAt(source, absStart),
          original: token,
          canonical,
        });
        edits.push({ start: absStart, end: absStart + token.length, replacement: canonical });
      }
    }
  }

  if (FIX_MODE && edits.length > 0) {
    let updated = source;
    for (let i = edits.length - 1; i >= 0; i--) {
      const edit = edits[i];
      if (!edit) continue;
      updated = updated.slice(0, edit.start) + edit.replacement + updated.slice(edit.end);
    }
    await fs.writeFile(file, updated, "utf8");
    fixedFilesCount++;
  }
}

if (FIX_MODE) {
  console.log(
    `[check:tailwind] 自动修复完成：已在 ${fixedFilesCount} 个文件中将 ${violations.length} 处类名更新为 Tailwind v4 规范写法。`,
  );
  process.exit(0);
}

if (violations.length > 0) {
  console.error(
    `\n[check:tailwind] 检测到 ${violations.length} 处非规范 Tailwind CSS v4 类名（可执行 \`node scripts/check-tailwind-canonical.ts --fix\` 自动修复）：`,
  );
  for (const v of violations.slice(0, 40)) {
    console.error(`  - ${v.file}:${v.line}  \`${v.original}\` -> \`${v.canonical}\``);
  }
  if (violations.length > 40) {
    console.error(`  ... 其余 ${violations.length - 40} 处已省略`);
  }
  process.exit(1);
}

console.log(`[check:tailwind] 通过：已扫描 ${files.length} 个样式与组件文件，0 处非规范类名。`);
