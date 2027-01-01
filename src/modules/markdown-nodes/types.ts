import type { Element, ElementContent } from "hast";

/**
 * 构建期 Markdown 富文本与自定义节点特征位集合
 */
export interface MarkdownFeatures {
  readonly hasMath: boolean;
  readonly hasCode: boolean;
  readonly hasPoem: boolean;
  readonly hasGithub: boolean;
  readonly hasAdmonition: boolean;
  readonly hasMedia: boolean;
}

/**
 * 供 `rehype-components` 使用的通用 HAST 节点渲染函数签名
 */
export type MarkdownNodeRenderer = (
  properties: Record<string, string | undefined>,
  children: ElementContent[],
) => Element;
