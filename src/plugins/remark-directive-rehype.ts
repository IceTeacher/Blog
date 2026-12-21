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

        const hast = h(node.name, attrs);
        node.data.hName = hast.tagName;
        node.data.hProperties = hast.properties;
      }
    });
  };
}
