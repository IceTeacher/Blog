import { h } from "hastscript";
import { visit } from "unist-util-visit";

interface DirectiveNode {
  type: string;
  name: string;
  attributes?: Record<string, string | boolean>;
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
    directiveLabel?: boolean;
  };
  children?: DirectiveNode[];
}

/**
 * 与原生 HTML 标签同名的指令需映射为专用 HAST 标签名，避免 `rehype-components`
 * 递归命中其自身渲染出的原生元素（如 `::video` -> `<video>`）或误拦截手写 HTML 标签。
 */
const DIRECTIVE_TAG_ALIAS: Readonly<Record<string, string>> = {
  video: "md-video",
};

/**
 * 将 remark-directive 节点转换为 HAST 元素属性，供后续 rehype-components 渲染
 */
export function parseDirectiveNode() {
  return (tree: DirectiveNode) => {
    visit(tree, (node: DirectiveNode) => {
      if (node.type === "containerDirective" || node.type === "leafDirective" || node.type === "textDirective") {
        if (!node.data) node.data = {};
        const attrs = (node.attributes ??= {});

        if (node.children && node.children.length > 0 && node.children[0]?.data?.directiveLabel) {
          attrs["has-directive-label"] = true;
        }

        const tagName = DIRECTIVE_TAG_ALIAS[node.name] ?? node.name;
        const hast = h(tagName, attrs);
        node.data.hName = hast.tagName;
        node.data.hProperties = hast.properties;
      }
    });
  };
}
