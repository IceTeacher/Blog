export interface ExpressiveCodeConfig {
  theme: string;
}

/** 构建期语法高亮和页面代码主题共用。 */
export const expressiveCodeConfig = {
  theme: "github-dark",
} as const satisfies ExpressiveCodeConfig;
