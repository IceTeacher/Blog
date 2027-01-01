import { rehypeTableWrap } from "@plugins/rehype-table-wrap";
import type { Element, Root } from "hast";
import { describe, expect, it } from "vitest";

function createTableElement(): Element {
  return {
    type: "element",
    tagName: "table",
    properties: {},
    children: [
      {
        type: "element",
        tagName: "tbody",
        properties: {},
        children: [
          {
            type: "element",
            tagName: "tr",
            properties: {},
            children: [
              {
                type: "element",
                tagName: "td",
                properties: {},
                children: [{ type: "text", value: "单元格" }],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("rehypeTableWrap", () => {
  it("将 Markdown 裸表格包裹在带无障碍属性的可滚动容器中", () => {
    const tree: Root = {
      type: "root",
      children: [createTableElement()],
    };

    rehypeTableWrap()(tree);

    expect(tree.children).toHaveLength(1);
    const wrapper = tree.children[0] as Element;
    expect(wrapper.tagName).toBe("div");
    expect(wrapper.properties?.className).toEqual(["table-wrapper"]);
    expect(wrapper.properties?.tabIndex).toBe(0);
    expect(wrapper.properties?.role).toBe("region");
    expect(wrapper.properties?.["aria-label"]).toBe("可横向滚动的数据表格");
    expect((wrapper.children[0] as Element).tagName).toBe("table");
  });

  it("重复执行或遇到已带 table-wrapper 的表格时保持幂等不嵌套", () => {
    const tree: Root = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "div",
          properties: { className: ["table-wrapper"] },
          children: [createTableElement()],
        },
      ],
    };

    const transform = rehypeTableWrap();
    transform(tree);
    transform(tree);

    const outer = tree.children[0] as Element;
    expect(outer.tagName).toBe("div");
    expect((outer.children[0] as Element).tagName).toBe("table");
  });
});
