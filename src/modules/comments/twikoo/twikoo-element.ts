import { captureTwikooStyles, ensureTwikooStyles, ensureTwikooThemeStylesheet, loadTwikooScript } from "./loader";

/**
 * Twikoo 视口懒加载 Web Component（<twikoo-comments>）
 *
 * Why: 评论区位于页面底部，延迟至距离视口 300px 时再加载外部脚本并初始化，
 * 可彻底消除对文章首屏 LCP / TBT 的阻塞，同时在 ClientRouter 卸载时断开观察器防泄漏。
 */
export class TwikooCommentsElement extends HTMLElement {
  private observer: IntersectionObserver | null = null;
  private mounted = false;
  private abortController: AbortController | null = null;

  connectedCallback(): void {
    this.mounted = false;
    this.abortController?.abort();
    this.abortController = new AbortController();

    const retryBtn = this.querySelector<HTMLButtonElement>("[data-twikoo-retry]");
    retryBtn?.addEventListener(
      "click",
      () => {
        this.mounted = false;
        void this.mountComments();
      },
      { signal: this.abortController.signal },
    );

    const rootMargin = this.dataset.lazyMargin || "300px";
    if (typeof IntersectionObserver === "undefined") {
      void this.mountComments();
      return;
    }

    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.observer?.disconnect();
          this.observer = null;
          void this.mountComments();
        }
      },
      { rootMargin },
    );

    this.observer.observe(this);
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.abortController?.abort();
    this.abortController = null;
    this.mounted = false;
  }

  private setState(state: "idle" | "loading" | "ready" | "error"): void {
    this.dataset.state = state;
    const statusEl = this.querySelector<HTMLElement>("[data-twikoo-status]");
    const errorEl = this.querySelector<HTMLElement>("[data-twikoo-error]");

    if (statusEl) {
      statusEl.classList.toggle("hidden", state !== "loading" && state !== "idle");
    }
    if (errorEl) {
      errorEl.classList.toggle("hidden", state !== "error");
    }
  }

  async mountComments(): Promise<void> {
    if (this.mounted) return;

    const envId = this.dataset.envId;
    const path = this.dataset.path;
    const scriptUrl = this.dataset.scriptUrl;
    const themeCssUrl = this.dataset.themeCssUrl;
    const lang = this.dataset.lang || "zh-CN";
    const mountTarget = this.querySelector<HTMLElement>("[data-twikoo-mount]");

    if (!envId || !path || !scriptUrl || !mountTarget) {
      this.setState("error");
      return;
    }

    this.mounted = true;
    this.setState("loading");

    try {
      const [api] = await Promise.all([
        loadTwikooScript(scriptUrl),
        themeCssUrl ? ensureTwikooThemeStylesheet(themeCssUrl) : Promise.resolve(),
      ]);
      if (!this.isConnected) return;

      ensureTwikooStyles();
      mountTarget.innerHTML = "";
      await api.init({
        envId,
        el: mountTarget,
        path,
        lang,
      });
      captureTwikooStyles();
      ensureTwikooStyles();

      if (this.isConnected) {
        this.setState("ready");
      }
    } catch {
      this.mounted = false;
      if (this.isConnected) {
        this.setState("error");
      }
    }
  }
}

export function registerTwikooComments(): void {
  if (typeof customElements !== "undefined" && !customElements.get("twikoo-comments")) {
    customElements.define("twikoo-comments", TwikooCommentsElement);
  }
}

registerTwikooComments();
