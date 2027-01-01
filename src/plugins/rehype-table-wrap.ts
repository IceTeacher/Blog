import type { Element, Parent, Root } from "hast";
import { visit } from "unist-util-visit";

const WRAPPER_CLASS = "table-wrapper";

function hasTableWrapperClass(node: Parent): boolean {
  if (node.type !== "element") return false;
  const el = node as Element;
  const className: unknown = el.properties?.className;
  if (Array.isArray(className)) {
    return className.some((item) => String(item) === WRAPPER_CLASS);
  }
  if (typeof className === "string") {
    return className.split(/\s+/).includes(WRAPPER_CLASS);
  }
  return false;
}

/**
 * Rehype 表格滚动包裹插件：为 Markdown 生成的裸 `<table>` 自动包裹可横向滚动容器
 *
 * Why: 窄屏（360px/390px）下多列对比表与含长内联代码的单元格会超出 `.custom-md` 内容宽，
 * 被外层 `#main-content` 的 `overflow-hidden` 直接截断（Firefox 因代码字体测宽略宽时裁切更重）；
 * 包裹 `<div class="table-wrapper" tabindex="0" role="region">` 后既保留桌面端原生 `display: table`
 * 满宽排版，又支持移动端横向滑动与键盘聚焦滚动，且对已包裹的表格保持幂等。
 */
export function rehypeTableWrap() {
  return (tree: Root) => {
    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "table" || !parent || typeof index !== "number") return;
      if (hasTableWrapperClass(parent)) return;

      const wrapper: Element = {
        type: "element",
        tagName: "div",
        properties: {
          className: [WRAPPER_CLASS],
          tabIndex: 0,
          role: "region",
          "aria-label": "可横向滚动的数据表格",
        },
        children: [node],
      };

      parent.children[index] = wrapper;
    });
  };
}
