/**
 * Umami 供应商适配器（轻量化 Post-Load 空闲异步注入 + 早期命令缓冲回放）
 *
 * Why: Umami `script.js` 压缩传输仅 ~2.85 KB、执行约 1~2 ms，经由共享 `script-lifecycle.ts`
 * 在 `window.load` 后的空闲时段直接异步注入（零 Partytown SW / 沙箱 iframe / 同步代理开销），
 * 切页前若尚未激活则保底唤醒，并跨 ClientRouter 同壳层与跨壳层切页持久存活且仅执行 1 次。
 */

import {
  type ManagedScheduleController,
  createIdleScriptScheduler,
  injectManagedHeadScript,
} from "../runtime/script-lifecycle";

export interface UmamiLoaderOptions {
  src: string;
  websiteId: string;
  idleTimeoutMs?: number;
}

interface QueuedUmamiCall {
  method: "track" | "identify";
  args: unknown[];
}

interface UmamiApiLike {
  track: (...args: unknown[]) => void | Promise<void>;
  identify: (...args: unknown[]) => void | Promise<void>;
}

type UmamiCapableWindow = Window & {
  umami?: UmamiApiLike;
};

const DEFAULT_UMAMI_IDLE_TIMEOUT_MS = 1500;
const VT_RETRY_DELAY_MS = 320;
const UMAMI_SCRIPT_SELECTOR = 'script[data-analytics-provider="umami"]';

const queuedCallsByStub = new WeakMap<UmamiApiLike, QueuedUmamiCall[]>();
let activeScheduler: ManagedScheduleController | null = null;

/**
 * 供测试重置加载调度状态
 */
export function resetUmamiLoaderForTest(): void {
  activeScheduler?.reset();
  activeScheduler = null;
}

/**
 * 幂等初始化 `window.umami` 早期调用队列，脚本就绪后自动回放缓冲的 `track`/`identify` 事件
 */
export function ensureUmamiQueue(win: UmamiCapableWindow = window as UmamiCapableWindow): UmamiApiLike {
  if (win.umami && typeof win.umami.track === "function") {
    return win.umami;
  }

  const queue: QueuedUmamiCall[] = [];
  const stub: UmamiApiLike = {
    track: (...args: unknown[]) => {
      queue.push({ method: "track", args });
    },
    identify: (...args: unknown[]) => {
      queue.push({ method: "identify", args });
    },
  };
  queuedCallsByStub.set(stub, queue);
  win.umami = stub;
  return stub;
}

function flushQueuedUmamiCalls(stub: UmamiApiLike, win: UmamiCapableWindow = window as UmamiCapableWindow): void {
  const realApi = win.umami;
  const queued = queuedCallsByStub.get(stub);
  if (!realApi || realApi === stub || !queued || queued.length === 0) return;

  const pending = queued.splice(0);
  for (const call of pending) {
    const fn = realApi[call.method];
    if (typeof fn === "function") {
      try {
        fn.apply(realApi, call.args);
      } catch {
        // 忽略第三方统计回放异常
      }
    }
  }
}

/**
 * 幂等向 `<head>` 异步注入 Umami 官方脚本（自动标记跨 ClientRouter 切页持久化与防重执行）
 */
export function injectUmamiScript(src: string, websiteId: string, doc: Document = document): HTMLScriptElement | null {
  const stub = ensureUmamiQueue();
  return injectManagedHeadScript({
    selector: UMAMI_SCRIPT_SELECTOR,
    persistId: "analytics-umami",
    src,
    async: true,
    defer: true,
    dataset: {
      websiteId,
      analyticsProvider: "umami",
    },
    onLoad: () => flushQueuedUmamiCalls(stub),
    doc,
  });
}

/**
 * 在 `window.load` 空闲时段异步激活 Umami（切页前若尚未激活则立即唤醒，确保 SPA 路由追踪完整）
 */
export function scheduleUmamiLoader(options: UmamiLoaderOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  ensureUmamiQueue();
  if (activeScheduler) return;

  const { src, websiteId, idleTimeoutMs = DEFAULT_UMAMI_IDLE_TIMEOUT_MS } = options;

  activeScheduler = createIdleScriptScheduler({
    isAlreadyActive: () => Boolean(document.querySelector(UMAMI_SCRIPT_SELECTOR)),
    onInject: () => {
      injectUmamiScript(src, websiteId, document);
    },
    idleTimeoutMs,
    fallbackDelayMs: 0,
    vtRetryDelayMs: VT_RETRY_DELAY_MS,
    wakeOnBeforeSwap: true,
  });
  activeScheduler.schedule();
}
