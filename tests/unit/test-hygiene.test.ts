import { describe, expect, it } from "vitest";
import { scanTestHygiene } from "../../scripts/check-test-hygiene.ts";

const MOCK_SECRETS = {
  clarityId: "example-clarity-id",
  umamiWebsiteId: "00000000-0000-0000-0000-000000000000",
};

describe("check-test-hygiene 测试与易变配置解耦守卫", () => {
  it("阻断硬编码友链条数、首页文章条数与生产统计 ID 字面量", () => {
    const bad = [
      "expect(friendLinks).toHaveLength(6);",
      "expect(friendLinks.length).toBe(5);",
      'await expect(page.locator("#main-content article")).toHaveCount(8);',
      'expect(cfg.clarity?.projectId).toBe("example-clarity-id");',
      'expect(cfg.umami?.websiteId).toBe("00000000-0000-0000-0000-000000000000");',
    ].join("\n");

    const violations = scanTestHygiene(bad, "tests/unit/bad.test.ts", MOCK_SECRETS);
    expect(violations).toHaveLength(5);
    expect(violations.map((v) => v.rule)).toEqual([
      "hardcoded-friend-count",
      "hardcoded-friend-count",
      "hardcoded-article-count",
      "hardcoded-analytics-id",
      "hardcoded-analytics-id",
    ]);
  });

  it("放行同源派生断言、空数量断言与显式 test-hygiene-ok 豁免", () => {
    const good = [
      "expect(friendLinks.length).toBeGreaterThan(0);",
      'await expect(page.locator("#main-content article")).toHaveCount(getExpectedPageCount(1));',
      'await expect(page.locator("#main-content article")).toHaveCount(0);',
      "expect(cfg.clarity?.projectId).toBe(siteConfig.analytics?.clarityId);",
      "expect(friendLinks).toHaveLength(3); // test-hygiene-ok: 独立构造的局部样本",
    ].join("\n");

    expect(scanTestHygiene(good, "tests/unit/good.test.ts", MOCK_SECRETS)).toHaveLength(0);
  });
});
