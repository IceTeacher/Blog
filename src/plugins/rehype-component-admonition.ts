import type { Element, ElementContent } from "hast";
import { h } from "hastscript";

export type AdmonitionType = "tip" | "note" | "important" | "caution" | "warning";

/**
 * 渲染自定义提示块（:::note / :::tip / :::important / :::warning / :::caution）
 */
export function AdmonitionComponent(
  properties: Record<string, unknown>,
  children: ElementContent[],
  type: AdmonitionType,
): Element {
  if (!Array.isArray(children) || children.length === 0) {
    return h("div", { class: "hidden" }, 'Invalid admonition directive. (Expected ":::note ... :::")');
  }

  let label: ElementContent | null = null;
  let bodyChildren = children;

  if (properties?.["has-directive-label"] && children[0]) {
    const firstChild = children[0];
    if (firstChild.type === "element") {
      label = { ...firstChild, tagName: "div" };
    } else {
      label = firstChild;
    }
    bodyChildren = children.slice(1);
  }

  return h("blockquote", { class: `admonition bdm-${type}` }, [
    h("span", { class: "bdm-title" }, label ? [label] : type.toUpperCase()),
    ...bodyChildren,
  ]);
}
