import { definePlugin } from "@expressive-code/core";
import type { Element } from "hast";

/**
 * Expressive Code 自定义复制按钮插件
 *
 * Why:
 * 1. 禁用 Expressive Code 自带的客户端复制脚本与默认按钮样式，注入轻量化纯 SVG 按钮标记，
 *    由站内统一事件委托处理复制动作与成功态反馈；
 * 2. 将按钮样式直接通过插件 `baseStyles` 注入 `ec.*.css`（无层级 CSS，位于 Expressive Code 全局
 *    `.expressive-code *:not(:is(svg, svg *)) { all: revert }` 之后），彻底杜绝 Tailwind v4 `@layer prose`
 *    被无层级 `all: revert` 击穿导致按钮退化移位、SVG 飘在代码块正中央且无法点击复制的层叠倒挂缺陷。
 */
function appendCopyButton(preNode: Element) {
  const copyButton: Element = {
    type: "element",
    tagName: "button",
    properties: {
      type: "button",
      className: ["copy-btn"],
      "aria-label": "复制代码",
    },
    children: [
      {
        type: "element",
        tagName: "div",
        properties: { className: ["copy-btn-icon"] },
        children: [
          {
            type: "element",
            tagName: "svg",
            properties: {
              viewBox: "0 -960 960 960",
              xmlns: "http://www.w3.org/2000/svg",
              className: ["copy-btn-icon", "copy-icon"],
            },
            children: [
              {
                type: "element",
                tagName: "path",
                properties: {
                  d: "M368.37-237.37q-34.48 0-58.74-24.26-24.26-24.26-24.26-58.74v-474.26q0-34.48 24.26-58.74 24.26-24.26 58.74-24.26h378.26q34.48 0 58.74 24.26 24.26 24.26 24.26 58.74v474.26q0 34.48-24.26 58.74-24.26 24.26-58.74 24.26H368.37Zm0-83h378.26v-474.26H368.37v474.26Zm-155 238q-34.48 0-58.74-24.26-24.26-24.26-24.26-58.74v-515.76q0-17.45 11.96-29.48 11.97-12.02 29.33-12.02t29.54 12.02q12.17 12.03 12.17 29.48v515.76h419.76q17.45 0 29.48 11.96 12.02 11.97 12.02 29.33t-12.02 29.54q-12.03 12.17-29.48 12.17H213.37Zm155-238v-474.26 474.26Z",
                },
                children: [],
              },
            ],
          },
          {
            type: "element",
            tagName: "svg",
            properties: {
              viewBox: "0 -960 960 960",
              xmlns: "http://www.w3.org/2000/svg",
              className: ["copy-btn-icon", "success-icon"],
            },
            children: [
              {
                type: "element",
                tagName: "path",
                properties: {
                  d: "m389-377.13 294.7-294.7q12.58-12.67 29.52-12.67 16.93 0 29.61 12.67 12.67 12.68 12.67 29.53 0 16.86-12.28 29.14L419.07-288.41q-12.59 12.67-29.52 12.67-16.94 0-29.62-12.67L217.41-430.93q-12.67-12.68-12.79-29.45-.12-16.77 12.55-29.45 12.68-12.67 29.62-12.67 16.93 0 29.28 12.67L389-377.13Z",
                },
                children: [],
              },
            ],
          },
        ],
      },
    ],
  };

  preNode.children ??= [];
  preNode.children.push(copyButton);
}

function traverseCodeAst(node: Element) {
  if (node.type === "element" && node.tagName === "pre") {
    appendCopyButton(node);
    return;
  }
  if (node.children) {
    for (const child of node.children) {
      if (child.type === "element") traverseCodeAst(child);
    }
  }
}

export function pluginCustomCopyButton() {
  return definePlugin({
    name: "Custom Copy Button",
    baseStyles: () => `
      .frame .copy-btn {
        position: absolute;
        top: 0.5rem;
        right: 0.5rem;
        z-index: 20;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2rem;
        height: 2rem;
        padding: 0;
        margin: 0;
        border: none;
        border-radius: 0.5rem;
        background-color: var(--codeblock-copy-bg);
        box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.25), 0 4px 6px -4px rgba(0, 0, 0, 0.25);
        cursor: pointer;
        opacity: 0;
        transition:
          opacity 150ms cubic-bezier(0.4, 0, 0.2, 1),
          background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
          transform 150ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      /* Why: 带文件名或终端标题栏的代码块需使用 Expressive Code 计算的 --button-spacing，避免按钮压盖标题栏 */
      .frame:is(.has-title, .is-terminal) .copy-btn {
        top: calc(var(--button-spacing) + 0.15rem);
      }

      .frame:hover .copy-btn,
      .frame .copy-btn:focus-visible,
      .frame .copy-btn.success {
        opacity: 1;
      }

      /* Why: 触屏端无法 hover，与 pluginLanguageBadge 的 margin-right: 3rem 避让规则配套，始终保持可点击 */
      @media (hover: none) {
        .frame .copy-btn {
          opacity: 1;
        }
      }

      .frame .copy-btn:hover {
        background-color: var(--codeblock-copy-bg-hover);
      }

      .frame .copy-btn:active {
        background-color: var(--codeblock-copy-bg-active);
        transform: scale(0.9);
      }

      .frame .copy-btn:focus-visible {
        outline: 2px solid var(--primary);
        outline-offset: 2px;
      }

      .frame .copy-btn.success {
        background-color: var(--codeblock-copy-bg-success);
      }

      .frame .copy-btn-icon {
        position: absolute;
        top: 50%;
        left: 50%;
        width: 1rem;
        height: 1rem;
        transform: translate(-50%, -50%);
        pointer-events: none;
        transition:
          opacity 150ms cubic-bezier(0.4, 0, 0.2, 1),
          fill 150ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      .frame .copy-btn .copy-icon {
        opacity: 1;
        fill: var(--codeblock-copy-icon);
      }

      .frame .copy-btn.success .copy-icon {
        opacity: 0;
      }

      .frame .copy-btn .success-icon {
        opacity: 0;
        fill: var(--deep-text);
      }

      .frame .copy-btn.success .success-icon {
        opacity: 1;
      }
    `,
    hooks: {
      postprocessRenderedBlock: (context) => {
        traverseCodeAst(context.renderData.blockAst as unknown as Element);
      },
    },
  });
}
