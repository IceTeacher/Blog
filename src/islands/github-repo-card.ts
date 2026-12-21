interface GitHubRepoPayload {
  description?: string | null;
  language?: string | null;
  forks?: number;
  stargazers_count?: number;
  owner?: { avatar_url?: string };
  license?: { spdx_id?: string } | null;
}

const CACHE_PREFIX = "gh-repo-card:";

function formatCompact(num: number | undefined): string {
  if (typeof num !== "number" || !Number.isFinite(num)) return "0";
  return Intl.NumberFormat("en-us", {
    notation: "compact",
    maximumFractionDigits: 1,
  })
    .format(num)
    .replaceAll("\u202f", "");
}

/**
 * GitHub 仓库卡片视口懒加载群岛（<github-repo-card>）
 *
 * Why: 替代原 Markdown 内联 `<script>`，仅当卡片接近视口时拉取 GitHub API，
 * 并将结果缓存至 sessionStorage，避免切页往返重复消耗 API 配额。
 */
export class GithubRepoCardElement extends HTMLElement {
  private observer: IntersectionObserver | null = null;
  private loaded = false;

  connectedCallback(): void {
    if (this.loaded) return;
    const repo = this.dataset.repo;
    if (!repo) return;

    if (typeof IntersectionObserver === "undefined") {
      void this.hydrate(repo);
      return;
    }

    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.observer?.disconnect();
          this.observer = null;
          void this.hydrate(repo);
        }
      },
      { rootMargin: "200px" },
    );
    this.observer.observe(this);
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private renderData(data: GitHubRepoPayload): void {
    const card = this.querySelector<HTMLElement>("[data-gc-card]");
    const descEl = this.querySelector<HTMLElement>("[data-gc-description]");
    const langEl = this.querySelector<HTMLElement>("[data-gc-language]");
    const starsEl = this.querySelector<HTMLElement>("[data-gc-stars]");
    const forksEl = this.querySelector<HTMLElement>("[data-gc-forks]");
    const licenseEl = this.querySelector<HTMLElement>("[data-gc-license]");
    const avatarEl = this.querySelector<HTMLElement>("[data-gc-avatar]");

    if (descEl) {
      descEl.textContent = data.description?.replace(/:[a-zA-Z0-9_]+:/g, "") || "暂无项目简介";
    }
    if (langEl && data.language) langEl.textContent = data.language;
    if (starsEl) starsEl.textContent = formatCompact(data.stargazers_count);
    if (forksEl) forksEl.textContent = formatCompact(data.forks);
    if (licenseEl) licenseEl.textContent = data.license?.spdx_id || "未声明协议";
    if (avatarEl && data.owner?.avatar_url) {
      avatarEl.style.backgroundImage = `url(${data.owner.avatar_url})`;
      avatarEl.style.backgroundColor = "transparent";
    }
    card?.classList.remove("fetch-waiting");
  }

  private async hydrate(repo: string): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;

    const cacheKey = `${CACHE_PREFIX}${repo}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        this.renderData(JSON.parse(cached) as GitHubRepoPayload);
        return;
      }
    } catch {
      // 忽略受限环境下的 sessionStorage 异常
    }

    try {
      const response = await fetch(`https://api.github.com/repos/${repo}`, {
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as GitHubRepoPayload;
      this.renderData(data);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify(data));
      } catch {
        // 忽略存储满错误
      }
    } catch {
      const card = this.querySelector<HTMLElement>("[data-gc-card]");
      const descEl = this.querySelector<HTMLElement>("[data-gc-description]");
      // Why: 必须移除 fetch-waiting 以退出透明占位动画，让降级文案可读且卡片恢复可点击跳转
      card?.classList.remove("fetch-waiting");
      card?.classList.add("fetch-error");
      if (descEl) {
        descEl.textContent = "暂时无法获取项目信息，点击前往 GitHub 查看";
      }
    }
  }
}

export function registerGithubRepoCard(): void {
  if (typeof customElements !== "undefined" && !customElements.get("github-repo-card")) {
    customElements.define("github-repo-card", GithubRepoCardElement);
  }
}

registerGithubRepoCard();
