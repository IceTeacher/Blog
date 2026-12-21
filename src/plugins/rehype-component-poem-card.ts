import type { Element, ElementContent } from "hast";
import { h } from "hastscript";

/**
 * 将诗词文本按行切分并去除空行
 */
export function splitPoemLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * 递归提取 HAST 节点中的纯文本
 */
export function extractHastText(node: ElementContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value || "";
  if ("children" in node && Array.isArray(node.children)) {
    return node.children.map((child) => extractHastText(child as ElementContent)).join("");
  }
  return "";
}

function createPoemParagraph(lines: string[]): Element {
  return h(
    "div",
    { class: "poem-paragraph" },
    lines.map((line) => h("div", { class: "poem-line" }, line)),
  );
}

function processPoemChild(child: ElementContent): ElementContent[] {
  if (child.type === "element" && child.tagName === "p") {
    const text = extractHastText(child).trim();
    return [createPoemParagraph(splitPoemLines(text))];
  }

  if (child.type === "element" && Array.isArray(child.children) && child.children.length > 0) {
    const processed = child.children.flatMap((grandchild) => {
      if (grandchild.type === "text") {
        return [createPoemParagraph(splitPoemLines(grandchild.value))];
      }
      return processPoemChild(grandchild);
    });
    return [h("div", { class: "poem-paragraph" }, processed)];
  }

  if (child.type === "text" && child.value) {
    return [createPoemParagraph(splitPoemLines(child.value))];
  }

  return [child];
}

/**
 * 渲染古风诗词卡片指令 `:::poem{title="..." author="..."}`
 *
 * Why: 字符收集已解耦至构建期确定性扫描器 `poem-font-collector.ts`，
 * 避免依赖 Rehype 与 Vite `buildStart` 的执行顺序巧合。
 */
export function PoemCardComponent(properties: Record<string, string | undefined>, children: ElementContent[]): Element {
  if (!Array.isArray(children) || children.length === 0) {
    return h("div", { class: "hidden" }, "无效的诗词指令。(需要包含诗词内容)");
  }

  const processedChildren = children.flatMap(processPoemChild);
  const headerChildren: Element[] = [];
  if (properties.title) {
    headerChildren.push(h("span", { class: "poem-title" }, properties.title));
  }
  if (properties.author) {
    headerChildren.push(h("span", { class: "poem-author" }, `/ ${properties.author}`));
  }

  return h("div", { class: "poem-card" }, [
    h("div", { class: "poem-header" }, headerChildren),
    h("div", { class: "poem-content" }, processedChildren),
  ]);
}
