import type { PagefindSearchEngine } from "./engine";
import { DEFAULT_RESULT_LIMIT } from "./worker-client";
/** 复用已就绪的主线程 Pagefind，保持与 Worker 一致的结果上限。 */
export function wrapWindowPagefind(instance: NonNullable<Window["pagefind"]>): PagefindSearchEngine {
  return {
    preload: instance.preload ? (query: string) => instance.preload!(query) : undefined,
    search: async (query: string, limit = DEFAULT_RESULT_LIMIT) => {
      const response = await instance.search(query);
      return Promise.all(response.results.slice(0, limit).map((item) => item.data()));
    },
  };
}

/** 仅在 Worker 不可用时加载完整引擎。 */
export async function loadMainThreadFallback(scriptUrl: string): Promise<PagefindSearchEngine | null> {
  try {
    // Why: 使用运行时字符串动态 import，防止 Vite 打包阶段将运行期产物 `/pagefind/pagefind.js` 解析为静态模块
    const mod = (await import(/* @vite-ignore */ scriptUrl)) as NonNullable<Window["pagefind"]>;
    await mod.options?.({ excerptLength: 20 });
    window.pagefind = mod;
    return wrapWindowPagefind(mod);
  } catch {
    return null;
  }
}
