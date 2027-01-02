import { derivePagefindPaths, PagefindDirectWorkerClient } from "./worker-client";
import { wrapWindowPagefind, loadMainThreadFallback } from "./fallback";
/**
 * Pagefind 站内搜索直连 Web Worker 客户端
 *
 * Why:
 * 原先通过 `import("/pagefind/pagefind.js")` 会在主线程先串行发起冗余 `HEAD` 探测请求，
 * 再下载并同步解析 47.2 KB 主线程回退引擎（含 32,768 次霍夫曼查找表初始化与 WASM 胶水），
 * 随后它自身又启动 `new Worker("/pagefind/pagefind-worker.js")`（42.9 KB，逻辑完全重复）。
 * 本模块直连 `pagefind-worker.js` JSON RPC 协议，将主线程搜索引擎代码量降至 0 B、总下载量减半，
 * 仅在浏览器不支持 Worker 或 Worker 失败（且非开发预览态）时平滑回退 `pagefind.js`。
 */

export interface SearchResultItem {
  url: string;
  meta: {
    title: string;
  };
  excerpt: string;
}

export interface PagefindSearchEngine {
  preload?: (query: string) => Promise<void>;
  search: (query: string, limit?: number) => Promise<SearchResultItem[]>;
  destroy?: () => Promise<void>;
}

let cachedEnginePromise: Promise<PagefindSearchEngine | null> | null = null;

/**
 * 供测试重置引擎缓存
 */
export function resetPagefindEngineForTest(): void {
  cachedEnginePromise = null;
}

/**
 * 按需获取 Pagefind 搜索引擎（优先直连 Dedicated Web Worker，零主线程 47.2 KB 引擎加载）
 */
export async function loadPagefindEngine(
  scriptUrl: string,
  options: { isDev?: boolean } = {},
): Promise<PagefindSearchEngine | null> {
  if (typeof window !== "undefined" && window.pagefind) {
    return wrapWindowPagefind(window.pagefind);
  }

  if (cachedEnginePromise) return cachedEnginePromise;

  cachedEnginePromise = (async () => {
    if (typeof Worker !== "undefined") {
      const { basePath, workerUrl } = derivePagefindPaths(scriptUrl);
      let client: PagefindDirectWorkerClient | null = null;
      try {
        client = new PagefindDirectWorkerClient(workerUrl, basePath);
        await client.init(20);
        return client;
      } catch {
        await client?.destroy();
        if (options.isDev) {
          cachedEnginePromise = null;
          return null;
        }
      }
    }

    const fallback = await loadMainThreadFallback(scriptUrl);
    if (!fallback) {
      cachedEnginePromise = null;
    }
    return fallback;
  })();

  return cachedEnginePromise;
}
