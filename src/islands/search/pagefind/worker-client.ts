import type { PagefindSearchEngine, SearchResultItem } from "./engine";
interface WorkerPendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

interface WorkerResponseMessage {
  id: string;
  result?: unknown;
  error?: string;
}

interface WorkerRawSearchResult {
  results?: Array<{
    id?: string;
    data?: string;
  }>;
}

const DEFAULT_INSTANCE_ID = "pf_0";
const WORKER_INIT_TIMEOUT_MS = 5000;
export const DEFAULT_RESULT_LIMIT = 10;

/**
 * 由 `/pagefind/pagefind.js` 地址推导同目录的 `/pagefind/pagefind-worker.js` 与索引根路径
 */
export function derivePagefindPaths(scriptUrl: string): { basePath: string; workerUrl: string } {
  const cleanUrl = scriptUrl.split("?")[0]?.split("#")[0] ?? scriptUrl;
  const slashIdx = cleanUrl.lastIndexOf("/");
  const basePath = slashIdx >= 0 ? cleanUrl.slice(0, slashIdx + 1) : "/pagefind/";
  return {
    basePath,
    workerUrl: `${basePath}pagefind-worker.js`,
  };
}

function detectDocumentLanguage(): string {
  if (typeof document === "undefined") return "unknown";
  return (document.documentElement.getAttribute("lang") || "unknown").toLowerCase();
}

/**
 * 直连 Pagefind Dedicated Web Worker 的轻量 JSON RPC 客户端
 */
export class PagefindDirectWorkerClient implements PagefindSearchEngine {
  private readonly worker: Worker;
  private readonly basePath: string;
  private readonly pending = new Map<string, WorkerPendingRequest>();
  private messageSeq = 0;
  private disposed = false;

  constructor(workerUrl: string, basePath: string) {
    this.basePath = basePath;
    this.worker = new Worker(workerUrl);

    this.worker.addEventListener("message", (event: MessageEvent<WorkerResponseMessage>) => {
      const { id, result, error } = event.data ?? {};
      const handler = this.pending.get(id);
      if (!handler) return;
      this.pending.delete(id);

      if (error) {
        handler.reject(new Error(error));
      } else {
        handler.resolve(result);
      }
    });

    this.worker.addEventListener("error", (event) => {
      const reason = new Error(event.message || "Pagefind worker encountered an error");
      this.rejectAllPending(reason);
    });
  }

  private rejectAllPending(reason: Error): void {
    const entries = Array.from(this.pending.values());
    this.pending.clear();
    for (const entry of entries) {
      entry.reject(reason);
    }
  }

  private callWorker(method: string, args: unknown[]): Promise<unknown> {
    if (this.disposed) {
      return Promise.reject(new Error("Pagefind worker client is already disposed"));
    }

    const id = `pf_msg_${this.messageSeq++}`;
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        const payload = { id, instanceId: DEFAULT_INSTANCE_ID, method, args };
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated Worker.postMessage 第二参数为 transferables，非 window targetOrigin
        this.worker.postMessage(payload);
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async init(excerptLength = 20): Promise<void> {
    let timerId: number | undefined;
    try {
      const initTask = this.callWorker("init", [
        {
          basePath: this.basePath,
          language: detectDocumentLanguage(),
          primary: true,
        },
      ]);
      const timeoutTask = new Promise<never>((_resolve, reject) => {
        timerId = window.setTimeout(
          () => reject(new Error("Pagefind worker initialization timeout")),
          WORKER_INIT_TIMEOUT_MS,
        );
      });
      await Promise.race([initTask, timeoutTask]);
    } finally {
      if (timerId !== undefined) window.clearTimeout(timerId);
    }

    await this.callWorker("options", [{ excerptLength }]);
  }

  async preload(query: string): Promise<void> {
    const trimmed = query.trim();
    if (!trimmed) return;
    try {
      await this.callWorker("preload", [trimmed, {}]);
    } catch {
      // 预热失败不阻断正式检索
    }
  }

  async search(query: string, limit = DEFAULT_RESULT_LIMIT): Promise<SearchResultItem[]> {
    const raw = (await this.callWorker("search", [query, {}])) as WorkerRawSearchResult | null;
    const rawResults = raw?.results ?? [];
    if (rawResults.length === 0) return [];

    const allDataIds = rawResults.map((item) => item.data).filter((id): id is string => typeof id === "string");
    const targetIds = allDataIds.slice(0, limit);

    try {
      const loaded = await Promise.all(
        targetIds.map((dataId) => this.callWorker("getData", [dataId]) as Promise<SearchResultItem | null>),
      );
      return loaded.filter((item): item is SearchResultItem => Boolean(item));
    } finally {
      // Why: 立即释放 Worker 侧全部 dataCallbacks 闭包，避免长会话连续检索造成内存持续累积
      for (const dataId of allDataIds) {
        void this.callWorker("releaseData", [dataId]).catch(() => {});
      }
    }
  }

  async destroy(): Promise<void> {
    if (this.disposed) return;
    try {
      await this.callWorker("destroy", []);
    } catch {
      // 忽略销毁期异常
    } finally {
      this.disposed = true;
      this.rejectAllPending(new Error("Pagefind worker destroyed"));
      this.worker.terminate();
    }
  }
}
