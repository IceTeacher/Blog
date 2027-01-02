import type { SearchResultItem } from "../pagefind/engine";
const SVG_NS = "http://www.w3.org/2000/svg";
const CHEVRON_RIGHT_PATH =
  "M310.6 233.4c12.5 12.5 12.5 32.8 0 45.3l-192 192c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L242.7 256L73.4 86.6c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l192 192z";

/**
 * 构造搜索结果标题右侧箭头 SVG（优先克隆 Astro 构建期预编译模板，独立测试环境则回退为同规格内联 SVG）
 */
function createSearchArrowIcon(template: HTMLTemplateElement | null): SVGSVGElement {
  const templatedSvg = template?.content.querySelector("svg");
  if (templatedSvg) {
    return templatedSvg.cloneNode(true) as SVGSVGElement;
  }

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 320 512");
  svg.setAttribute("width", "0.63em");
  svg.setAttribute("height", "1em");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "my-auto shrink-0 translate-x-1 text-[0.75rem] text-(--primary) transition");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", CHEVRON_RIGHT_PATH);
  svg.appendChild(path);
  return svg;
}

/**
 * 同步清空按钮显隐态（同时维护 hidden 属性与 Tailwind flex/hidden 类，确保无样式表与生产构建下行为一致）
 */
export function syncClearButtonVisibility(input: HTMLInputElement | null, clearBtn: HTMLButtonElement | null): void {
  if (!input || !clearBtn) return;
  const hasValue = input.value.length > 0;
  clearBtn.hidden = !hasValue;
  clearBtn.classList.toggle("hidden", !hasValue);
  clearBtn.classList.toggle("flex", hasValue);
}
/** 将结果列表和空状态限定在当前搜索面板内。 */
export function createSearchRenderer(resultsContainer: HTMLElement | null, arrowTemplate: HTMLTemplateElement | null) {
  const renderResults = (items: SearchResultItem[]) => {
    if (!resultsContainer) return;
    resultsContainer.replaceChildren();

    const fragment = document.createDocumentFragment();
    for (const item of items) {
      const link = document.createElement("a");
      link.href = item.url;
      link.className =
        "transition first-of-type:mt-2 lg:first-of-type:mt-0 group block rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active)";

      const titleEl = document.createElement("div");
      titleEl.className = "transition text-90 inline-flex items-center font-bold group-hover:text-(--primary)";
      titleEl.textContent = item.meta.title;
      titleEl.appendChild(createSearchArrowIcon(arrowTemplate));

      const excerptEl = document.createElement("div");
      excerptEl.className = "transition text-sm text-50";
      // Pagefind excerpt 仅包含安全的 <mark> 高亮片段
      excerptEl.innerHTML = item.excerpt;

      link.append(titleEl, excerptEl);
      fragment.appendChild(link);
    }

    resultsContainer.appendChild(fragment);
  };

  const renderMessage = (message: string) => {
    if (!resultsContainer) return;
    resultsContainer.replaceChildren();
    const emptyEl = document.createElement("div");
    emptyEl.setAttribute("data-search-empty", "");
    emptyEl.className = "px-3 py-4 text-center text-sm text-50";
    emptyEl.textContent = message;
    resultsContainer.appendChild(emptyEl);
  };

  return { renderResults, renderMessage };
}
