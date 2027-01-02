/**
 * 测试与易变站点配置解耦门禁脚本
 *
 * Why: 强制落实 AGENTS.md 第 5.6 节规范，防止单元测试与 Playwright E2E
 * 硬编码友链总数、首页文章数或生产统计 ID，导致日常增删友链、发新文章或改配置时触发假阴性失败。
 */
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface TestHygieneViolation {
  file: string;
  line: number;
  rule:
    | "hardcoded-friend-count"
    | "hardcoded-article-count"
    | "hardcoded-post"
    | "hardcoded-analytics-id"
    | "direct-playwright-import"
    | "forbid-networkidle"
    | "unsafe-routing";
  message: string;
}

export interface SiteConfigLiterals {
  umamiWebsiteId?: string;
}

const OPT_OUT_RE = /\/\/\s*test-hygiene-ok\s*:/;
const FRIEND_COUNT_RE =
  /\bexpect\s*\(\s*friendLinks(?:\.length)?\s*\)\s*\.\s*(?:toHaveLength|toBe|toEqual)\s*\(\s*([1-9]\d*)\s*\)/;
const ARTICLE_COUNT_RE = /#main-content\s+article[\s\S]{0,80}\.toHaveCount\s*\(\s*([1-9]\d*)\s*\)/;
const DIRECT_PLAYWRIGHT_TEST_IMPORT_RE = /^\s*import\s+\{[^}]*\btest\b[^}]*\}\s+from\s+["']@playwright\/test["']/;
const POST_LITERAL_RE = /["'`]\/posts\/[^\s/"'`$*?]+\/["'`]|data-archive-post.*hasText:\s*["'][^"']+["']/;
const NETWORK_IDLE_WAIT_RE = /waitUntil\s*:\s*["']networkidle["']/;

/**
 * 扫描单个测试文件内容，检出硬编码的易变站点数据断言
 */
export function scanTestHygiene(source: string, relPath: string, literals: SiteConfigLiterals): TestHygieneViolation[] {
  const violations: TestHygieneViolation[] = [];
  const unsafeRoutes = new Set(
    Array.from(
      source.matchAll(/\.route\s*\(\s*(?:["']\*\*\/\*["']|\/\^https\?.*\(\?!|EXTERNAL_HTTP_URL_PATTERN)/g),
      (m) => source.slice(0, m.index).split("\n").length,
    ),
  );
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (OPT_OUT_RE.test(line)) continue;
    const lineNo = i + 1;

    if (
      relPath.startsWith("tests/e2e/") &&
      (/(?:\.newContext|\bbrowser\.newPage)\s*\(/.test(line) || unsafeRoutes.has(lineNo))
    ) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "unsafe-routing",
        message: "请使用公共上下文并将模拟限定到目标资源",
      });
    }
    if (FRIEND_COUNT_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "hardcoded-friend-count",
        message: "禁止硬编码友链条数（请改用 friendLinks.length 同源校验或 Schema 合法性断言）",
      });
    }

    if (ARTICLE_COUNT_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "hardcoded-article-count",
        message: "禁止硬编码首页文章卡片条数（请改用 tests/helpers/site-data.ts 的 getExpectedPageCount 动态派生）",
      });
    }

    if (literals.umamiWebsiteId && line.includes(literals.umamiWebsiteId)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "hardcoded-analytics-id",
        message: "禁止硬编码生产 umami.websiteId 字面量（请使用虚构测试样本或从环境变量同源派生）",
      });
    }

    if (relPath.startsWith("tests/e2e/") && DIRECT_PLAYWRIGHT_TEST_IMPORT_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "direct-playwright-import",
        message: "E2E 用例必须从 ../helpers/e2e-fixture 导入 test/expect，禁止绕过公共安全边界 Fixture",
      });
    }

    if (relPath.startsWith("tests/e2e/") && POST_LITERAL_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "hardcoded-post",
        message: "请按正文特征选取已发布文章，并通过归档链接进入。",
      });
    }
    if (relPath.startsWith("tests/e2e/") && NETWORK_IDLE_WAIT_RE.test(line)) {
      violations.push({
        file: relPath,
        line: lineNo,
        rule: "forbid-networkidle",
        message: '真实网络 E2E 禁止盲用 waitUntil: "networkidle"（请改用 "load"/"domcontentloaded" + 显式语义等待）',
      });
    }
  }

  return violations;
}

async function extractSiteConfigLiterals(root: string): Promise<SiteConfigLiterals> {
  const siteSource = await fs.readFile(path.join(root, "src/config/site/metadata.ts"), "utf8");
  const umamiWebsiteId = siteSource.match(/\bwebsiteId\s*:\s*["']([^"']+)["']/)?.[1];
  return { umamiWebsiteId };
}

async function collectTestFiles(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === "helpers" || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTestFiles(fullPath)));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      files.push(fullPath);
    }
  }
  return files.toSorted();
}

const isMain = path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
if (isMain) {
  const root = process.cwd();
  const literals = await extractSiteConfigLiterals(root);
  const testFiles = await collectTestFiles(path.join(root, "tests"));
  const violations: TestHygieneViolation[] = [];

  for (const file of testFiles) {
    const relPath = path.relative(root, file).replaceAll(path.sep, "/");
    if (relPath === "tests/unit/test-hygiene.test.ts") continue;
    const source = await fs.readFile(file, "utf8");
    violations.push(...scanTestHygiene(source, relPath, literals));
  }

  if (violations.length > 0) {
    console.error(`\n[check:test-hygiene] 检测到 ${violations.length} 处易变配置/内容硬编码：`);
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
    process.exit(1);
  }

  console.log(`[check:test-hygiene] 通过：已扫描 ${testFiles.length} 个测试文件，0 处易变配置硬编码。`);
}
