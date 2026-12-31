/**
 * Umami 轻量化空闲异步加载器（替代重型 Partytown Service Worker + 同步 XHR 代理层）
 *
 * Why:
 * 1. Umami `script.js` 压缩传输仅 ~2.85 KB、执行约 1~2 ms；实测此前用 Partytown 在无 COEP 环境下托管它，
 *    反而额外引入 50.5 KB SW + 49.2 KB sandbox iframe + 21 次唤醒主线程的同步 `POST /~partytown/proxytown`；
 * 2. 改为在 `window.load` 后的 `requestIdleCallback` 空闲片（且避让 `vt-cover-active` 共享元素飞行帧）
 *    直接异步注入官方 `<script async defer>`，同时通过轻量命令缓冲队列承接脚本就绪前的 `window.umami.track/identify`，
 *    实现首屏 0 ms 争抢、0 代理请求、0 沙箱 iframe，并与主线程 `web-vitals-bridge.ts` 无缝配合。
 */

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

const queuedCallsByStub = new WeakMap<UmamiApiLike, QueuedUmamiCall[]>();

type IdleCapableWindow = Window & {
  umami?: UmamiApiLike;
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const DEFAULT_UMAMI_IDLE_TIMEOUT_MS = 1500;
const VT_RETRY_DELAY_MS = 320;

let scheduled = false;
let cleanupListeners: (() => void) | null = null;
let pendingTimerId: number | null = null;
let pendingIdleHandle: number | null = null;

function clearPendingSchedule(): void {
  if (typeof window === "undefined") return;
  const win = window as IdleCapableWindow;

  if (pendingTimerId !== null) {
    window.clearTimeout(pendingTimerId);
    pendingTimerId = null;
  }
  if (pendingIdleHandle !== null && typeof win.cancelIdleCallback === "function") {
    win.cancelIdleCallback(pendingIdleHandle);
    pendingIdleHandle = null;
  }
  cleanupListeners?.();
  cleanupListeners = null;
}

/**
 * 供测试重置加载调度状态
 */
export function resetUmamiLoaderForTest(): void {
  clearPendingSchedule();
  scheduled = false;
}

/**
 * 幂等初始化 `window.umami` 早期调用队列，脚本就绪后自动回放缓冲的 `track`/`identify` 事件
 */
export function ensureUmamiQueue(win: IdleCapableWindow = window as IdleCapableWindow): UmamiApiLike {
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

function flushQueuedUmamiCalls(stub: UmamiApiLike, win: IdleCapableWindow = window as IdleCapableWindow): void {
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
 * 幂等向 `<head>` 异步注入 Umami 官方脚本（带 `transition-persist` 防止切页移除）
 */
export function injectUmamiScript(src: string, websiteId: string, doc: Document = document): HTMLScriptElement | null {
  const existing = doc.querySelector<HTMLScriptElement>('script[data-analytics-provider="umami"]');
  if (existing) return existing;

  const head = doc.head;
  if (!head) return null;

  const stub = ensureUmamiQueue();
  const script = doc.createElement("script");
  script.async = true;
  script.defer = true;
  script.src = src;
  script.dataset.websiteId = websiteId;
  script.dataset.analyticsProvider = "umami";
  script.dataset.astroTransitionPersist = "analytics-umami";
  script.addEventListener("load", () => flushQueuedUmamiCalls(stub), { once: true });
  head.appendChild(script);
  return script;
}

/**
 * 在 `window.load` 空闲时段异步激活 Umami（切页前若尚未激活则立即唤醒，确保 SPA 路由追踪完整）
 */
export function scheduleUmamiLoader(options: UmamiLoaderOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  ensureUmamiQueue();
  if (scheduled) return;
  scheduled = true;

  const { src, websiteId, idleTimeoutMs = DEFAULT_UMAMI_IDLE_TIMEOUT_MS } = options;
  const win = window as IdleCapableWindow;
  let idleArmed = false;

  const tryInject = (): void => {
    if (document.querySelector('script[data-analytics-provider="umami"]')) {
      clearPendingSchedule();
      return;
    }

    if (document.documentElement.classList.contains("vt-cover-active")) {
      pendingTimerId = window.setTimeout(tryInject, VT_RETRY_DELAY_MS);
      return;
    }

    clearPendingSchedule();
    injectUmamiScript(src, websiteId, document);
  };

  const scheduleWhenIdle = (): void => {
    if (idleArmed) return;
    idleArmed = true;

    if (typeof win.requestIdleCallback === "function") {
      pendingIdleHandle = win.requestIdleCallback(tryInject, { timeout: idleTimeoutMs });
      return;
    }
    pendingTimerId = window.setTimeout(tryInject, 0);
  };

  const onLoad = (): void => {
    scheduleWhenIdle();
  };

  const onBeforeSwap = (): void => {
    tryInject();
  };

  document.addEventListener("astro:before-swap", onBeforeSwap, { once: true });

  if (document.readyState === "complete") {
    scheduleWhenIdle();
  } else {
    window.addEventListener("load", onLoad, { once: true });
  }

  cleanupListeners = () => {
    window.removeEventListener("load", onLoad);
    document.removeEventListener("astro:before-swap", onBeforeSwap);
  };
}
