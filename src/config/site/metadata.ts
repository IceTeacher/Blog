import type { AnalyticsDefaults } from "@modules/analytics/types";

export interface SiteConfig {
  title: string;
  subtitle: string;
  lang: string;
  icp?: {
    text: string;
    url: string;
  };
  analytics?: AnalyticsDefaults;
}

/**
 * 站点元信息、语言与备案参数。
 *
 * Why: 站点统计实例（Umami）不再硬编码于公开源码，统一通过构建环境变量
 * `PUBLIC_UMAMI_SCRIPT_URL` 与 `PUBLIC_UMAMI_WEBSITE_ID`
 * （GitHub Actions `production` Environment Variables）按需注入。
 */
export const siteConfig: SiteConfig = {
  title: "雨后初晴社",
  subtitle: "宇文Teacher的个人博客",
  lang: "zh_CN",
  icp: {
    text: "豫ICP备19036546号-1",
    url: "https://beian.miit.gov.cn/",
  },
};
