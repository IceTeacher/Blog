export interface LicenseConfig {
  enable: boolean;
  name: string;
  url: string;
}

/** 文章底部的版权许可。 */
export const licenseConfig: LicenseConfig = {
  enable: true,
  name: "CC BY-NC-SA 4.0",
  url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};
