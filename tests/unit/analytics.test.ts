import fs from "node:fs";
import path from "node:path";
import { siteConfig } from "@config/site";
import {
  DEFAULT_CLARITY_TAG_BASE_URL,
  buildClarityTagUrl,
  deriveUmamiApiEndpoint,
  isLoopbackHostname,
  resolveAnalyticsConfig,
  resolveAnalyticsEnable,
  resolveClarityId,
  resolveUmamiScriptUrl,
  resolveUmamiWebsiteId,
  shouldRunAnalyticsOnHost,
  toAnalyticsRuntimePayload,
} from "@modules/analytics/config";
import {
  buildUmamiPerformanceBody,
  computeInpFromInteractions,
  normalizeSameOriginReferrer,
} from "@modules/analytics/web-vitals-bridge";
import { PARTYTOWN_LIB_PATH } from "@plugins/astro-partytown";
import { describe, expect, it } from "vitest";

describe("双站点统计配置解析与安全校验", () => {
  it("未传环境变量时应回退至默认配置、遵循 PROD 开关且兼容仓库 siteConfig.analytics", () => {
    const mockDefaults = {
      clarityId: "demo_clarity1",
      umami: {
        src: "https://stats.example.test/script.js",
        websiteId: "11111111-2222-4333-8444-555555555555",
      },
    };
    const mockProdCfg = resolveAnalyticsConfig({ PROD: true }, mockDefaults);
    expect(mockProdCfg.enable).toBe(true);
    expect(mockProdCfg.partytownLib).toBe(PARTYTOWN_LIB_PATH);
    expect(mockProdCfg.clarity?.projectId).toBe(mockDefaults.clarityId);
    expect(mockProdCfg.clarity?.strategy).toBe("idle");
    expect(mockProdCfg.umami?.src).toBe(mockDefaults.umami.src);
    expect(mockProdCfg.umami?.websiteId).toBe(mockDefaults.umami.websiteId);
    expect(mockProdCfg.umami?.apiEndpoint).toBe("https://stats.example.test/api/send");
    expect(mockProdCfg.umami?.strategy).toBe("worker");

    const devCfg = resolveAnalyticsConfig({ PROD: false }, mockDefaults);
    expect(devCfg.enable).toBe(false);

    // 同源校验仓库当前 siteConfig.analytics 可正常解析且派生地址一致（不硬编码具体域名/ID）
    const repoProdCfg = resolveAnalyticsConfig({ PROD: true });
    expect(repoProdCfg.enable).toBe(true);
    expect(repoProdCfg.partytownLib).toBe(PARTYTOWN_LIB_PATH);

    const payload = toAnalyticsRuntimePayload(repoProdCfg);
    if (siteConfig.analytics?.clarityId) {
      expect(repoProdCfg.clarity?.projectId).toBe(siteConfig.analytics.clarityId);
      expect(payload.clarity?.tagUrl).toBe(`${DEFAULT_CLARITY_TAG_BASE_URL}${siteConfig.analytics.clarityId}`);
    } else {
      expect(repoProdCfg.clarity).toBeNull();
    }

    if (siteConfig.analytics?.umami?.src && siteConfig.analytics.umami.websiteId) {
      const expectedEndpoint = deriveUmamiApiEndpoint(siteConfig.analytics.umami.src);
      expect(repoProdCfg.umami?.src).toBe(siteConfig.analytics.umami.src);
      expect(repoProdCfg.umami?.websiteId).toBe(siteConfig.analytics.umami.websiteId);
      expect(repoProdCfg.umami?.apiEndpoint).toBe(expectedEndpoint);
      expect(payload.umami?.apiEndpoint).toBe(expectedEndpoint);
    } else {
      expect(repoProdCfg.umami).toBeNull();
    }
  });

  it("应支持通过 PUBLIC_* 环境变量覆盖、裁剪空白及单项禁用", () => {
    const customUuid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const overridden = resolveAnalyticsConfig({
      PROD: false,
      PUBLIC_ANALYTICS_ENABLE: " true ",
      PUBLIC_CLARITY_ID: "  custom_id-12  ",
      PUBLIC_UMAMI_SCRIPT_URL: "  https://stats.example.com/sub/script.js  ",
      PUBLIC_UMAMI_WEBSITE_ID: `  ${customUuid}  `,
    });

    expect(overridden.enable).toBe(true);
    expect(overridden.clarity?.projectId).toBe("custom_id-12");
    expect(overridden.umami?.src).toBe("https://stats.example.com/sub/script.js");
    expect(overridden.umami?.apiEndpoint).toBe("https://stats.example.com/sub/api/send");
    expect(overridden.umami?.websiteId).toBe(customUuid);

    const disabledItems = resolveAnalyticsConfig({
      PROD: true,
      PUBLIC_CLARITY_ID: "off",
      PUBLIC_UMAMI_WEBSITE_ID: "false",
    });
    expect(disabledItems.enable).toBe(true);
    expect(disabledItems.clarity).toBeNull();
    expect(disabledItems.umami).toBeNull();

    const forceOff = resolveAnalyticsConfig({ PROD: true, PUBLIC_ANALYTICS_ENABLE: "0" });
    expect(forceOff.enable).toBe(false);
  });

  it("应拒绝伪协议、注入字符、非法 UUID 与非法布尔开关", () => {
    expect(() => resolveAnalyticsEnable("maybe", true)).toThrow(/PUBLIC_ANALYTICS_ENABLE/);
    expect(() => resolveClarityId("abc/../../evil")).toThrow(/PUBLIC_CLARITY_ID/);
    expect(() => resolveClarityId("x")).toThrow(/PUBLIC_CLARITY_ID/);
    expect(() => resolveUmamiScriptUrl("javascript:alert(1)")).toThrow(/PUBLIC_UMAMI_SCRIPT_URL/);
    expect(() => resolveUmamiScriptUrl('https://a.com/s.js"><script>')).toThrow(/PUBLIC_UMAMI_SCRIPT_URL/);
    expect(() => resolveUmamiWebsiteId("not-a-valid-uuid")).toThrow(/PUBLIC_UMAMI_WEBSITE_ID/);
  });

  it("应正确推导 Umami /api/send 端点、Clarity 标签地址与本地回环主机门控", () => {
    expect(deriveUmamiApiEndpoint("https://umami.example.com/script.js?v=2")).toBe(
      "https://umami.example.com/api/send",
    );
    expect(deriveUmamiApiEndpoint("/analytics/script.js")).toBe("/analytics/api/send");
    expect(buildClarityTagUrl("example-clarity-id")).toBe("https://www.clarity.ms/tag/example-clarity-id");

    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("::1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("preview.localhost")).toBe(true);
    expect(isLoopbackHostname("www.rainafter.cn")).toBe(false);

    expect(shouldRunAnalyticsOnHost("127.0.0.1", false)).toBe(false);
    expect(shouldRunAnalyticsOnHost("127.0.0.1", true)).toBe(true);
    expect(shouldRunAnalyticsOnHost("www.rainafter.cn", false)).toBe(true);
  });
});

describe("Web Vitals 桥接器纯函数与布局解耦契约", () => {
  it("应按 Umami 官方 P98 算法计算 INP 并构建完整性能信标载荷", () => {
    expect(computeInpFromInteractions(new Map())).toBeUndefined();
    expect(
      computeInpFromInteractions(
        new Map([
          [1, 120],
          [2, 48],
          [3, 240],
        ]),
      ),
    ).toBe(240);

    // 100 次交互时 index = floor(0.02 * 100) = 2，取降序第 3 大的值
    const many = new Map<number, number>();
    for (let i = 1; i <= 100; i++) {
      many.set(i, i * 10);
    }
    expect(computeInpFromInteractions(many)).toBe(980);

    expect(normalizeSameOriginReferrer("https://www.rainafter.cn/about/", "https://www.rainafter.cn")).toBe("/about/");
    expect(normalizeSameOriginReferrer("https://github.com/", "https://www.rainafter.cn")).toBe("https://github.com/");

    const body = buildUmamiPerformanceBody(
      "00000000-0000-0000-0000-000000000000",
      {
        url: "https://www.rainafter.cn/",
        title: "雨后初晴社 - 宇文Teacher的个人博客",
        referrer: "",
        startTime: 0,
        isInitialLoad: true,
        ttfb: 42,
        fcp: 180,
        lcp: 320,
        cls: 0.01,
        inp: 56,
        flushed: false,
      },
      {
        screen: "1440x900",
        language: "zh-CN",
        hostname: "www.rainafter.cn",
        nowMs: 1234.6,
      },
    );

    expect(body).toEqual({
      type: "performance",
      payload: {
        website: "00000000-0000-0000-0000-000000000000",
        screen: "1440x900",
        language: "zh-CN",
        title: "雨后初晴社 - 宇文Teacher的个人博客",
        hostname: "www.rainafter.cn",
        url: "https://www.rainafter.cn/",
        referrer: "",
        ttfb: 42,
        fcp: 180,
        lcp: 320,
        cls: 0.01,
        inp: 56,
        duration: 1235,
      },
    });
  });

  it("BaseLayout.astro 不得再硬编码 Clarity 或 Umami，必须通过 AnalyticsHead 统一挂载", () => {
    const layoutPath = path.resolve(process.cwd(), "src/layouts/BaseLayout.astro");
    const content = fs.readFileSync(layoutPath, "utf-8");

    expect(content).not.toContain("clarity.ms");
    expect(content).not.toContain("data-website-id");
    expect(content).toContain("<AnalyticsHead");
  });
});
