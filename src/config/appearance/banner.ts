/** 供页面分享图和已发出的邮件长期使用的公开地址。 */
export const DEFAULT_BANNER_URL = "/images/banner.jpg";

export interface BannerConfig {
  enable: boolean;
  src: string;
  position?: "top" | "center" | "bottom";
  credit: {
    enable: boolean;
    text: string;
    url?: string;
  };
}

/** 头图显示位置、图片和署名。 */
export const bannerConfig: BannerConfig = {
  enable: true,
  src: DEFAULT_BANNER_URL,
  position: "center",
  credit: {
    enable: true,
    text: "空色天絵 / NEO TOKYO NOIR 01",
    url: "https://www.pixiv.net/artworks/111024784",
  },
};
