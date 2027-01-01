import fs from "node:fs";
import path from "node:path";
import { friendLinks, siteExchangeProfile } from "@config/friends";
import { profileConfig, siteConfig } from "@config/site";
import {
  BANNER_MAX_EXTEND_PX,
  BANNER_MAX_HEIGHT_HOME_PX,
  BANNER_MAX_HEIGHT_PX,
  getBannerBaseHeightPx,
  getBannerExtendOffsetPx,
} from "@constants/layout";
import {
  DEFAULT_TWIKOO_VERSION,
  resolveTwikooConfig,
  resolveTwikooScriptUrl,
  resolveTwikooVersion,
  twikooConfig,
} from "@modules/comments/twikoo/config";
import { formatDateToMMDD, formatDateToYYYYMMDD } from "@utils/date-utils";
import { hasMathSyntax } from "@modules/markdown-nodes/detect";
import { clampHue } from "@utils/setting-utils";
import {
  extractDisplayHost,
  getCategoryUrl,
  getPostCommentPath,
  getPostUrlBySlug,
  getTagUrl,
  pathsEqual,
  toAbsoluteUrl,
} from "@utils/url-utils";
import { describe, expect, it } from "vitest";

describe("URL 与历史路径兼容性工具", () => {
  it("应忽略首尾斜杠与大小写进行路径比较", () => {
    expect(pathsEqual("/", "")).toBe(true);
    expect(pathsEqual("/Archive/", "archive")).toBe(true);
    expect(pathsEqual("/posts/a/", "/posts/b/")).toBe(false);
  });

  it("文章 URL 严格保留末尾斜杠，评论路径严格保持历史无尾斜杠契约", () => {
    expect(getPostUrlBySlug("海棠花开春风徐来")).toBe("/posts/海棠花开春风徐来/");
    expect(getPostCommentPath("海棠花开春风徐来")).toBe("/posts/海棠花开春风徐来");
  });

  it("归档分类与标签筛选 URL 应生成规范的查询参数", () => {
    expect(getTagUrl("随笔")).toBe("/archive/?tag=%E9%9A%8F%E7%AC%94");
    expect(getCategoryUrl("代码人生")).toBe("/archive/?category=%E4%BB%A3%E7%A0%81%E4%BA%BA%E7%94%9F");
    expect(getCategoryUrl(null)).toBe("/archive/?uncategorized=true");
    expect(getCategoryUrl("未分类")).toBe("/archive/?uncategorized=true");
  });

  it("toAbsoluteUrl 应正确解析相对与绝对封面地址", () => {
    expect(toAbsoluteUrl("/images/banner.jpg", "https://www.rainafter.cn/")).toBe(
      "https://www.rainafter.cn/images/banner.jpg",
    );
    expect(toAbsoluteUrl("https://cdn.example.com/a.webp", "https://www.rainafter.cn/")).toBe(
      "https://cdn.example.com/a.webp",
    );
  });
});

describe("日期、色相与数学公式检测工具", () => {
  it("应正确格式化 YYYY-MM-DD 与 MM-DD", () => {
    const date = new Date(2025, 3, 9);
    expect(formatDateToYYYYMMDD(date)).toBe("2025-04-09");
    expect(formatDateToMMDD(date)).toBe("04-09");
  });

  it("应将非法色相值钳位到 [0, 360]", () => {
    expect(clampHue(-20)).toBe(0);
    expect(clampHue(420)).toBe(360);
    expect(clampHue(Number.NaN)).toBe(250);
  });

  it("应精准识别 LaTeX 公式并忽略代码块中的 $ 符号", () => {
    expect(hasMathSyntax("普通文本 $E = mc^2$ 公式")).toBe(true);
    expect(hasMathSyntax("$$\n\\sum_{i=1}^n i\n$$")).toBe(true);
    expect(hasMathSyntax("```bash\necho $HOME\n```\n普通正文")).toBe(false);
    expect(hasMathSyntax("价格为 $100 和 $200 之间有空格不误判? 仅行内 `$var`")).toBe(false);
  });

  it("Banner 高度与延展偏移应保持 4px 对齐并在极端高视口下严格封顶防跳变", () => {
    // 常规移动端与 900p 桌面保持原生 vh 比例
    expect(getBannerBaseHeightPx(844)).toBeCloseTo(295.4, 1);
    expect(getBannerExtendOffsetPx(844)).toBe(252);
    expect(getBannerBaseHeightPx(900)).toBe(315);
    expect(getBannerExtendOffsetPx(900)).toBe(268);

    // 超过 1000px（如 1080p / 4K 竖屏 / Lighthouse 全页截图 3470px）必须严格封顶
    expect(getBannerBaseHeightPx(1080)).toBe(BANNER_MAX_HEIGHT_PX);
    expect(getBannerExtendOffsetPx(1080)).toBe(BANNER_MAX_EXTEND_PX);
    expect(getBannerBaseHeightPx(3470)).toBe(BANNER_MAX_HEIGHT_PX);
    expect(getBannerExtendOffsetPx(3470)).toBe(BANNER_MAX_EXTEND_PX);
    expect(getBannerBaseHeightPx(3470) + getBannerExtendOffsetPx(3470)).toBe(BANNER_MAX_HEIGHT_HOME_PX);
    expect(getBannerExtendOffsetPx(3470) % 4).toBe(0);

    // 异常非正高度安全归零
    expect(getBannerBaseHeightPx(-100)).toBe(0);
    expect(getBannerExtendOffsetPx(-100)).toBe(0);
  });

  it("router-bridge 客户端入口不得依赖 @utils/url-utils 或 @i18n，防止整份多语言字典打入首屏 JS", () => {
    const bridgePath = path.resolve(process.cwd(), "src/islands/router-bridge.ts");
    const content = fs.readFileSync(bridgePath, "utf-8");

    expect(content).not.toContain("@utils/url-utils");
    expect(content).not.toContain("@i18n/");
    expect(content).not.toMatch(/from\s+["']\.\/cover-transition["']/);
  });
});

describe("友链与 Twikoo 独立升级配置契约", () => {
  it("友链配置满足数据结构与 URL 契约、复用站点互换信息并正确解析域名", () => {
    expect(friendLinks.length).toBeGreaterThan(0);

    const seenSiteKeys = new Set<string>();
    for (const item of friendLinks) {
      expect(Object.keys(item).toSorted()).toEqual(["desc", "imgurl", "siteurl", "title"]);
      expect("tags" in item).toBe(false);
      expect(item.title.trim().length).toBeGreaterThan(0);
      expect(item.desc.trim().length).toBeGreaterThan(0);

      const parsedSiteUrl = new URL(item.siteurl);
      expect(["http:", "https:"]).toContain(parsedSiteUrl.protocol);
      if (/^\/(?!\/)/.test(item.imgurl)) {
        expect(item.imgurl.length).toBeGreaterThan(1);
      } else {
        const parsedImgUrl = new URL(item.imgurl);
        expect(["http:", "https:"]).toContain(parsedImgUrl.protocol);
      }

      const normalizedSiteKey = `${parsedSiteUrl.hostname.replace(/^www\./, "").toLowerCase()}${parsedSiteUrl.pathname.replace(/\/+$/, "")}`;
      expect(seenSiteKeys.has(normalizedSiteKey), `检测到重复友链地址：${item.siteurl}`).toBe(false);
      seenSiteKeys.add(normalizedSiteKey);
    }

    expect(siteExchangeProfile.title).toBe(siteConfig.title);
    expect(siteExchangeProfile.desc).toBe(profileConfig.bio ?? siteConfig.subtitle);
    expect(["http:", "https:"]).toContain(new URL(siteExchangeProfile.siteurl).protocol);
    expect(["http:", "https:"]).toContain(new URL(siteExchangeProfile.imgurl).protocol);
    expect(extractDisplayHost("https://www.toubiec.cn")).toBe("toubiec.cn");
    expect(extractDisplayHost("https://blog.aulypc0x0.online")).toBe("blog.aulypc0x0.online");
  });

  it("支持通过环境变量覆盖 Twikoo 版本与脚本镜像，并拦截非法注入参数", () => {
    // 1. 未传环境变量时回退默认版本
    const defaultCfg = resolveTwikooConfig({});
    expect(defaultCfg.version).toBe(DEFAULT_TWIKOO_VERSION);
    expect(resolveTwikooScriptUrl(defaultCfg)).toBe(
      `https://registry.npmmirror.com/twikoo/${DEFAULT_TWIKOO_VERSION}/files/dist/twikoo.min.js`,
    );

    // 2. 传入 PUBLIC_TWIKOO_VERSION 生成对应版本 CDN 地址
    const upgradedCfg = resolveTwikooConfig({ PUBLIC_TWIKOO_VERSION: "2.1.0" });
    expect(upgradedCfg.version).toBe("2.1.0");
    expect(resolveTwikooScriptUrl(upgradedCfg)).toBe(
      "https://registry.npmmirror.com/twikoo/2.1.0/files/dist/twikoo.min.js",
    );

    // 3. 首尾空白自动裁剪，且 PUBLIC_TWIKOO_SCRIPT_URL 优先级高于版本号
    const trimmedCfg = resolveTwikooConfig({
      PUBLIC_TWIKOO_VERSION: "  2.0.21-beta.1  ",
      PUBLIC_TWIKOO_SCRIPT_URL: "  https://static.rainafter.cn/twikoo.min.js  ",
    });
    expect(trimmedCfg.version).toBe("2.0.21-beta.1");
    expect(resolveTwikooScriptUrl(trimmedCfg)).toBe("https://static.rainafter.cn/twikoo.min.js");

    // 4. 非法路径穿越或伪协议必须抛出明确错误
    expect(() => resolveTwikooVersion("2.0.20/../../evil")).toThrow(/PUBLIC_TWIKOO_VERSION/);
    expect(() => resolveTwikooConfig({ PUBLIC_TWIKOO_SCRIPT_URL: "javascript:alert(1)" })).toThrow(
      /PUBLIC_TWIKOO_SCRIPT_URL/,
    );
    expect(resolveTwikooScriptUrl(twikooConfig)).toContain(`/twikoo/${twikooConfig.version}/`);
  });
});
