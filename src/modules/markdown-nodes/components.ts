import type { ElementContent } from "hast";
import { AdmonitionComponent } from "./admonition/render/component";
import { GithubCardComponent } from "./github-card/render/component";
import { GalleryComponent } from "./media/render/gallery";
import { VideoComponent } from "./media/render/video";
import { PoemCardComponent } from "./poem-card/render/component";

/**
 * 构建期纯 TS 自定义 Markdown 节点注册表（专供 `astro.config.ts` 的 `rehype-components` 消费）
 *
 * Why: `astro.config.ts` 在 Node 配置加载阶段执行，无法解析 Vite `*.css?url` 与浏览器运行时代码；
 * 将纯 HAST 渲染映射独立为无副作用入口，彻底隔离构建配置、按需样式与客户端群岛。
 */
export const markdownNodeComponents = {
  github: GithubCardComponent,
  poem: PoemCardComponent,
  gallery: (props: Record<string, unknown>, children: ElementContent[]) => GalleryComponent(props, children),
  "md-video": (props: Record<string, unknown>, children: ElementContent[]) => VideoComponent(props, children),
  note: (props: Record<string, unknown>, children: ElementContent[]) => AdmonitionComponent(props, children, "note"),
  tip: (props: Record<string, unknown>, children: ElementContent[]) => AdmonitionComponent(props, children, "tip"),
  important: (props: Record<string, unknown>, children: ElementContent[]) =>
    AdmonitionComponent(props, children, "important"),
  caution: (props: Record<string, unknown>, children: ElementContent[]) =>
    AdmonitionComponent(props, children, "caution"),
  warning: (props: Record<string, unknown>, children: ElementContent[]) =>
    AdmonitionComponent(props, children, "warning"),
};
