import { matchesArchiveFilter, parseArchiveQuery } from "@utils/content/archive";

/**
 * 归档页渐进式查询参数筛选群岛（<archive-filter>）
 *
 * Why: 归档时间轴 100% 由 Astro SSG 预渲染直出（首屏 0 闪动且搜索引擎完全收录），
 * 本群岛仅在 URL 存在 `?tag=`、`?category=` 或 `?uncategorized=true` 时对预渲染 DOM
 * 进行轻量显隐筛选并同步更新各年份计数，实现零框架运行时的渐进增强体验。
 */
export class ArchiveFilterElement extends HTMLElement {
  connectedCallback(): void {
    this.applyFilterFromLocation();
  }

  applyFilterFromLocation(search: string = window.location.search): void {
    const criteria = parseArchiveQuery(search);
    const hasFilter = criteria.tags.length > 0 || criteria.categories.length > 0 || criteria.uncategorized;

    const yearGroups = this.querySelectorAll<HTMLElement>("[data-archive-year]");
    const singularLabel = this.dataset.postCountLabel || "篇文章";
    const pluralLabel = this.dataset.postsCountLabel || "篇文章";

    for (const group of yearGroups) {
      const items = group.querySelectorAll<HTMLElement>("[data-archive-post]");
      let visibleCount = 0;

      for (const item of items) {
        if (!hasFilter) {
          item.classList.remove("hidden");
          visibleCount++;
          continue;
        }

        const rawTags = item.dataset.tags ?? "";
        const tags = rawTags ? rawTags.split("\u001f").filter(Boolean) : [];
        const category = item.dataset.category || null;
        const matched = matchesArchiveFilter({ tags, category }, criteria);

        item.classList.toggle("hidden", !matched);
        if (matched) visibleCount++;
      }

      group.classList.toggle("hidden", visibleCount === 0);
      const countEl = group.querySelector<HTMLElement>("[data-year-count]");
      if (countEl) {
        countEl.textContent = `${visibleCount} ${visibleCount === 1 ? singularLabel : pluralLabel}`;
      }
    }
  }
}

export function registerArchiveFilter(): void {
  if (typeof customElements !== "undefined" && !customElements.get("archive-filter")) {
    customElements.define("archive-filter", ArchiveFilterElement);
  }
}

registerArchiveFilter();
