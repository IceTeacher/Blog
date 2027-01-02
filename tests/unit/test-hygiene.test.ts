import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanTestHygiene } from "../../scripts/check-test-hygiene.ts";
import { assertDistMatchesE2eAnalytics, E2E_ANALYTICS_ENV } from "../../scripts/e2e-env.ts";

const MOCK_SECRETS = {
  umamiWebsiteId: "00000000-0000-0000-0000-000000000000",
};

describe("check-test-hygiene 测试与易变配置解耦守卫", () => {
  it("阻断硬编码友链条数、首页文章条数与生产统计 ID 字面量", () => {
    const bad = [
      "expect(friendLinks).toHaveLength(6);",
      "expect(friendLinks.length).toBe(5);",
      'await expect(page.locator("#main-content article")).toHaveCount(8);',
      'expect(cfg.umami?.websiteId).toBe("00000000-0000-0000-0000-000000000000");',
    ].join("\n");

    const violations = scanTestHygiene(bad, "tests/unit/bad.test.ts", MOCK_SECRETS);
    expect(violations).toHaveLength(4);
    expect(violations.map((v) => v.rule)).toEqual([
      "hardcoded-friend-count",
      "hardcoded-friend-count",
      "hardcoded-article-count",
      "hardcoded-analytics-id",
    ]);
  });

  it("放行同源派生断言、空数量断言与显式 test-hygiene-ok 豁免", () => {
    const good = [
      "expect(friendLinks.length).toBeGreaterThan(0);",
      'await expect(page.locator("#main-content article")).toHaveCount(getExpectedPageCount(1));',
      'await expect(page.locator("#main-content article")).toHaveCount(0);',
      "expect(cfg.umami?.websiteId).toBe(siteConfig.analytics?.umami?.websiteId);",
      "expect(friendLinks).toHaveLength(3); // test-hygiene-ok: 独立构造的局部样本",
    ].join("\n");

    expect(scanTestHygiene(good, "tests/unit/good.test.ts", MOCK_SECRETS)).toHaveLength(0);
  });

  it("阻断 E2E 用例绕过公共 Fixture 或盲用 waitUntil: networkidle", () => {
    const directImport = 'import { expect, test } from "@playwright/test";';
    const violations = scanTestHygiene(directImport, "tests/e2e/sample.spec.ts", MOCK_SECRETS);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("direct-playwright-import");

    const networkIdle = 'await page.goto("/", { waitUntil: "networkidle" });';
    const idleViolations = scanTestHygiene(networkIdle, "tests/e2e/sample.spec.ts", MOCK_SECRETS);
    expect(idleViolations).toHaveLength(1);
    expect(idleViolations[0]?.rule).toBe("forbid-networkidle");

    const fixtureImport = 'import { expect, test } from "../helpers/e2e-fixture";';
    expect(scanTestHygiene(fixtureImport, "tests/e2e/sample.spec.ts", MOCK_SECRETS)).toHaveLength(0);
  });

  it("E2E 产物一致性格检应对无统计变量的普通构建 fail-fast，并对 E2E 产物放行", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rainafter-e2e-env-"));
    try {
      fs.mkdirSync(path.join(tmpDir, "pagefind"), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, "pagefind", "pagefind-entry.json"), '{"languages":{}}', "utf8");
      fs.writeFileSync(path.join(tmpDir, "index.html"), "<html><head><title>plain</title></head></html>", "utf8");

      expect(() => assertDistMatchesE2eAnalytics(tmpDir, E2E_ANALYTICS_ENV)).toThrow(/build:e2e/);

      fs.writeFileSync(
        path.join(tmpDir, "index.html"),
        `<html><head><script id="analytics-runtime-config" data-analytics-umami="true">{"umami":{"websiteId":"${E2E_ANALYTICS_ENV.PUBLIC_UMAMI_WEBSITE_ID}"}}</script></head></html>`,
        "utf8",
      );
      expect(() => assertDistMatchesE2eAnalytics(tmpDir, E2E_ANALYTICS_ENV)).not.toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it("拦截归档标题和文章 slug 字面量，允许动态选文", () => {
  const sample = [
    'const path=encodeURI("/posts/指定标题/");',
    'page.locator("a[data-archive-post]", {hasText:"具体文章"});',
    'page.locator("a[data-archive-post]", {hasText:post.title});',
    "page.locator('a[href^=\"/posts/\"]');",
  ].join("\n");
  expect(scanTestHygiene(sample, "tests/e2e/sample.spec.ts", {}).map((v) => [v.line, v.rule])).toEqual([
    [1, "hardcoded-post"],
    [2, "hardcoded-post"],
  ]);
});
it("拦截宽泛网络替换与绕过公共上下文的用例", () => {
  for (const line of [
    'page.route("**/*", handler)',
    'page.route(\n  "**/*", handler)',
    "browser.newContext()",
    "browser.newPage()",
    "page.route(/^https?:... (?!127)/, handler)",
  ]) {
    expect(scanTestHygiene(line, "tests/e2e/example.spec.ts", {}).map((v) => v.rule)).toContain("unsafe-routing");
  }
});
