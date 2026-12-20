/**
 * 单文件行数门禁检查脚本
 *
 * Why: 强制落实 AGENTS.md 中的「单文件 ≤ 500 行」可维护性红线，
 * 防止布局文件或工具模块演变为难以维护的巨型单文件。
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

interface LineCountViolation {
  file: string;
  lines: number;
}

const MAX_LINES = 500;
const TARGET_DIRS = ["src", "scripts", "tests"] as const;
const ALLOWED_EXTS = new Set([".ts", ".mts", ".js", ".mjs", ".astro", ".css"]);
const IGNORED_SEGMENTS = new Set(["content", "assets", "node_modules", "dist"]);

/**
 * 递归收集目标目录下需要检查的源码文件
 */
async function collectFiles(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (IGNORED_SEGMENTS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (ALLOWED_EXTS.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

const root = process.cwd();
const allFiles = (await Promise.all(TARGET_DIRS.map((dir) => collectFiles(path.join(root, dir))))).flat();

const violations: LineCountViolation[] = [];
for (const file of allFiles) {
  const content = await fs.readFile(file, "utf8");
  const lines = content.split("\n").length;
  if (lines > MAX_LINES) {
    violations.push({ file: path.relative(root, file), lines });
  }
}

if (violations.length > 0) {
  console.error(`\n[check:lines] 检测到 ${violations.length} 个文件超过 ${MAX_LINES} 行红线：`);
  for (const v of violations) {
    console.error(`  - ${v.file}: ${v.lines} 行`);
  }
  process.exit(1);
}

console.log(`[check:lines] 通过：已扫描 ${allFiles.length} 个源码文件，全部 ≤ ${MAX_LINES} 行。`);
