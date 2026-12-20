/**
 * 站点配置与主题系统类型定义
 */

export type LightDarkMode = "light" | "dark" | "auto";

export interface Favicon {
  src: string;
  theme?: "light" | "dark";
  sizes?: string;
}

export interface SiteConfig {
  title: string;
  subtitle: string;
  lang: string;
  themeColor: {
    hue: number;
    fixed: boolean;
  };
  banner: {
    enable: boolean;
    src: string;
    position?: "top" | "center" | "bottom";
    credit: {
      enable: boolean;
      text: string;
      url?: string;
    };
  };
  toc: {
    enable: boolean;
    depth: 1 | 2 | 3;
  };
  favicon: Favicon[];
  icp?: {
    text: string;
    url: string;
  };
  analytics?: {
    clarityId?: string;
    umami?: {
      src: string;
      websiteId: string;
    };
  };
}

export enum LinkPreset {
  Home = 0,
  Archive = 1,
  About = 2,
  Friends = 3,
  Travellings = 4,
}

export interface NavBarLink {
  name: string;
  url: string;
  external?: boolean;
}

export interface NavBarConfig {
  links: (NavBarLink | LinkPreset)[];
}

export type SocialIconKey = "qq" | "github" | "mail";

export interface ProfileLink {
  name: string;
  icon: SocialIconKey;
  url: string;
}

export interface ProfileConfig {
  avatar?: string;
  name: string;
  bio?: string;
  links: ProfileLink[];
}

export interface LicenseConfig {
  enable: boolean;
  name: string;
  url: string;
}

export interface ExpressiveCodeConfig {
  theme: string;
}
