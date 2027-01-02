import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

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

/** 导航链接的展示顺序，可混用预设和自定义链接。 */
export const navBarConfig: NavBarConfig = {
  links: [LinkPreset.Home, LinkPreset.Archive, LinkPreset.About, LinkPreset.Friends, LinkPreset.Travellings],
};

/**
 * 导航栏预设链接映射表
 */
export const LinkPresets: Record<LinkPreset, NavBarLink> = {
  [LinkPreset.Home]: {
    name: i18n(I18nKey.home),
    url: "/",
  },
  [LinkPreset.About]: {
    name: i18n(I18nKey.about),
    url: "/about/",
  },
  [LinkPreset.Archive]: {
    name: i18n(I18nKey.archive),
    url: "/archive/",
  },
  [LinkPreset.Friends]: {
    name: i18n(I18nKey.friends),
    url: "/friends/",
  },
  [LinkPreset.Travellings]: {
    name: i18n(I18nKey.travellings),
    url: "https://www.travellings.cn/go.html",
    external: true,
  },
};
