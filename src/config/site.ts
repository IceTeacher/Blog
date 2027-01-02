import {
  type Favicon,
  type LicenseConfig,
  LinkPreset,
  type NavBarConfig,
  type ProfileConfig,
  type SiteConfig,
} from "./types";

/**
 * 默认亮/暗自适应 Favicon 配置（当 siteConfig.favicon 为空时启用）
 */
export const defaultFavicons: Favicon[] = [
  { src: "/favicon/favicon-light-32.png", theme: "light", sizes: "32x32" },
  { src: "/favicon/favicon-light-128.png", theme: "light", sizes: "128x128" },
  { src: "/favicon/favicon-light-180.png", theme: "light", sizes: "180x180" },
  { src: "/favicon/favicon-light-192.png", theme: "light", sizes: "192x192" },
  { src: "/favicon/favicon-dark-32.png", theme: "dark", sizes: "32x32" },
  { src: "/favicon/favicon-dark-128.png", theme: "dark", sizes: "128x128" },
  { src: "/favicon/favicon-dark-180.png", theme: "dark", sizes: "180x180" },
  { src: "/favicon/favicon-dark-192.png", theme: "dark", sizes: "192x192" },
];

/**
 * 站点基础配置（集中维护标题、主题色、横幅与备案参数）
 *
 * Why: 站点统计实例（Umami）不再硬编码于公开源码，统一通过构建环境变量
 * `PUBLIC_UMAMI_SCRIPT_URL` 与 `PUBLIC_UMAMI_WEBSITE_ID`
 * （GitHub Actions `production` Environment Variables）按需注入。
 */
export const siteConfig: SiteConfig = {
  title: "雨后初晴社",
  subtitle: "宇文Teacher的个人博客",
  lang: "zh_CN",
  themeColor: {
    hue: 250,
    fixed: false,
  },
  banner: {
    enable: true,
    src: "/images/banner.jpg",
    position: "center",
    credit: {
      enable: true,
      text: "空色天絵 / NEO TOKYO NOIR 01",
      url: "https://www.pixiv.net/artworks/111024784",
    },
  },
  toc: {
    enable: true,
    depth: 3,
  },
  favicon: [],
  icp: {
    text: "豫ICP备19036546号-1",
    url: "https://beian.miit.gov.cn/",
  },
};

export const navBarConfig: NavBarConfig = {
  links: [LinkPreset.Home, LinkPreset.Archive, LinkPreset.About, LinkPreset.Friends, LinkPreset.Travellings],
};

export const profileConfig: ProfileConfig = {
  avatar: "assets/images/avatar.jpg",
  name: "宇文Teacher",
  bio: "雨中，听雨声轻灵。雨后，赏水木清华。聆听这广阔天地，感受那动人瞬间。",
  links: [
    {
      name: "QQ",
      icon: "qq",
      url: "http://wpa.qq.com/msgrd?v=3&uin=897431372&site=qq&menu=yes",
    },
    {
      name: "GitHub",
      icon: "github",
      url: "https://github.com/IceTeacher",
    },
  ],
};

export const licenseConfig: LicenseConfig = {
  enable: true,
  name: "CC BY-NC-SA 4.0",
  url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const expressiveCodeConfig = {
  theme: "github-dark",
} as const;

/** 每页展示的文章数，供分页和测试同源使用。 */
export const PAGE_SIZE = 8;
