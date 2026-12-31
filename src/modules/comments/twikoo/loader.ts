/**
 * Twikoo 前端脚本单例加载器
 *
 * Why: 使用单例 Promise 保证在 `<ClientRouter />` 多次切页或并发挂载场景下，
 * 同一版本的 Twikoo 脚本只会被注入并解析一次；加载失败时自动清空缓存以支持用户点击重试。
 */

export interface TwikooInitOptions {
  envId: string;
  el: string | HTMLElement;
  path: string;
  lang?: string;
}

export interface TwikooGlobalApi {
  init: (options: TwikooInitOptions) => Promise<void> | void;
}

declare global {
  interface Window {
    twikoo?: TwikooGlobalApi;
  }
}

const pendingLoads = new Map<string, Promise<TwikooGlobalApi>>();

interface CachedTwikooStyle {
  cssText: string;
  attrs: Array<[string, string]>;
}

/**
 * 缓存 Twikoo 运行时动态注入的 `<style data-twikoo>` 快照
 *
 * Why: Twikoo 前端脚本（twikoo.min.js）仅在首次执行时作为模块顶层副作用向 `<head>` 注入
 * `<style data-twikoo="">`，后续 `window.twikoo.init()` 不会重新注入；而 Astro `<ClientRouter />`
 * 切页调用 `swapHeadElements()` 会移除静态 HTML 中不存在的运行时 `<style>` 节点。
 * 将样式快照保存在模块内存中，切回文章/友链页时即可零网络开销即时自愈。
 */
let cachedTwikooStyles: CachedTwikooStyle[] = [];

export function resetTwikooLoaderForTest(): void {
  pendingLoads.clear();
  cachedTwikooStyles = [];
}

/**
 * 捕获当前文档中由 Twikoo 注入的 `style[data-twikoo]` 节点
 */
export function captureTwikooStyles(doc: Document = document): number {
  const styles = Array.from(doc.querySelectorAll<HTMLStyleElement>("style[data-twikoo]")).filter((el) =>
    Boolean(el.textContent && el.textContent.trim() !== ""),
  );
  if (styles.length === 0) return cachedTwikooStyles.length;

  cachedTwikooStyles = styles.map((el) => ({
    cssText: el.textContent ?? "",
    attrs: Array.from(el.attributes).map((attr) => [attr.name, attr.value]),
  }));
  return cachedTwikooStyles.length;
}

/**
 * 确保当前文档 `<head>` 存在 Twikoo 基础样式；若在 ClientRouter 切页后被清理则自动恢复
 */
export function ensureTwikooStyles(doc: Document = document): boolean {
  if (typeof doc === "undefined" || !doc.head) return false;

  const existing = doc.head.querySelectorAll<HTMLStyleElement>("style[data-twikoo]");
  if (existing.length > 0) {
    captureTwikooStyles(doc);
    return true;
  }

  if (cachedTwikooStyles.length === 0) return false;

  for (const snapshot of cachedTwikooStyles) {
    const styleEl = doc.createElement("style");
    for (const [name, value] of snapshot.attrs) {
      styleEl.setAttribute(name, value);
    }
    if (!styleEl.hasAttribute("data-twikoo")) {
      styleEl.setAttribute("data-twikoo", "");
    }
    styleEl.textContent = snapshot.cssText;
    doc.head.appendChild(styleEl);
  }
  return true;
}

/**
 * 按需加载本站评论区主题适配样式表（避开首屏 `<head>` 渲染阻塞，与 Twikoo 脚本并行加载）
 */
export function ensureTwikooThemeStylesheet(cssUrl: string, doc: Document = document): Promise<void> {
  if (!cssUrl || typeof doc === "undefined" || !doc.head) return Promise.resolve();
  const existing = doc.head.querySelector<HTMLLinkElement>(`link[data-twikoo-theme-css="${CSS.escape(cssUrl)}"]`);
  if (existing) return Promise.resolve();

  return new Promise((resolve) => {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = cssUrl;
    link.dataset.twikooThemeCss = cssUrl;
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => resolve(), { once: true });
    doc.head.appendChild(link);
  });
}

export function loadTwikooScript(scriptUrl: string): Promise<TwikooGlobalApi> {
  if (typeof window !== "undefined" && window.twikoo?.init) {
    ensureTwikooStyles();
    return Promise.resolve(window.twikoo);
  }

  const selector = `script[data-twikoo-src="${CSS.escape(scriptUrl)}"]`;
  const existingScript = document.querySelector<HTMLScriptElement>(selector);
  const existingPromise = pendingLoads.get(scriptUrl);

  // Why: 若脚本尚未加载完成时发生 ClientRouter 切页，`swapHeadElements` 可能已移除原 `<script>`，
  // 此时需丢弃悬空的 pending Promise 并重新注入，避免评论区永久卡在 loading 态。
  if (existingPromise && existingScript) {
    return existingPromise;
  }
  if (existingPromise && !existingScript) {
    pendingLoads.delete(scriptUrl);
  }

  const loaderPromise = new Promise<TwikooGlobalApi>((resolve, reject) => {
    const deleteIfCurrent = () => {
      // Why: 若旧 <script> 被切页移除后才延迟触发 error，禁止误删后续重建请求的缓存条目。
      if (pendingLoads.get(scriptUrl) === loaderPromise) {
        pendingLoads.delete(scriptUrl);
      }
    };

    const handleSuccess = () => {
      if (window.twikoo?.init) {
        captureTwikooStyles();
        ensureTwikooStyles();
        resolve(window.twikoo);
      } else {
        deleteIfCurrent();
        reject(new Error("Twikoo script loaded, but window.twikoo.init is unavailable."));
      }
    };

    const handleError = () => {
      deleteIfCurrent();
      reject(new Error(`Failed to load Twikoo script from ${scriptUrl}`));
    };

    if (existingScript) {
      existingScript.addEventListener("load", handleSuccess, { once: true });
      existingScript.addEventListener("error", handleError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    script.defer = true;
    script.dataset.twikooSrc = scriptUrl;
    script.addEventListener("load", handleSuccess, { once: true });
    script.addEventListener("error", handleError, { once: true });
    document.head.appendChild(script);
  });

  pendingLoads.set(scriptUrl, loaderPromise);
  return loaderPromise;
}
