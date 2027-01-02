import { siteConfig } from "@config/site/metadata";
import type I18nKey from "./i18nKey";
import { en } from "./languages/en";
import { zh_CN } from "./languages/zh_CN";

export type Translation = {
  [K in I18nKey]: string;
};

const defaultTranslation = zh_CN;

const translationMap: Record<string, Translation> = {
  en,
  en_us: en,
  zh_cn: zh_CN,
  "zh-cn": zh_CN,
};

/**
 * 根据语言代码获取翻译词典，未命中时回退至默认简体中文
 */
export function getTranslation(lang: string): Translation {
  return translationMap[lang.toLowerCase()] ?? defaultTranslation;
}

/**
 * 读取当前站点语言下的多语言文案
 */
export function i18n(key: I18nKey): string {
  const lang = siteConfig.lang || "zh_CN";
  return getTranslation(lang)[key];
}
