/**
 * 统计子系统共享脚本生命周期与 ClientRouter `<head>` 跨切页持久化原语
 *
 * Why:
 * 1. Umami 与 Clarity 均需在 `window.load` 后的空闲时段异步注入，并避让 `vt-cover-active` 视图过渡帧；
 *    将调度原语集中于此，消除两个供应商加载器的重复状态机与清理样板；
 * 2. Astro `<ClientRouter />` 切页调用 `swapHeadElements(newDoc)` 时，仅当 `newDoc.head` 也存在相同
 *    `data-astro-transition-persist` 节点时才保留当前 `<head>` 节点，否则直接 `el.remove()`。
 *    运行时动态注入的 `<script>` 不在目标页静态 HTML 中，因此必须由单一 `astro:before-swap` 处理器按序执行：
 *    ① 先唤醒待注入的切页保底脚本（防竞态）；
 *    ② 再为当前活文档 `<head>` 中带 `data-runtime-head-persist="true"` 的节点向 `newDoc.head` 写入同 ID 占位 `<meta>`，
 *       借用 Astro 原生 `persistedHeadElement` 在同壳层与跨壳层（`/404/`）切页中保留真实 `<script>` 并自动丢弃占位；
 * 3. 同时为动态脚本写入 `data-astro-exec=""`，防止 Astro `runScripts()` 在切页后将其克隆并重复执行。
 */

export interface ManagedHeadScriptOptions {
  readonly selector: string;
  readonly persistId: string;
  readonly src: string;
  readonly async?: boolean;
  readonly defer?: boolean;
  readonly dataset?: Readonly<Record<string, string>>;
  readonly onLoad?: () => void;
  readonly doc?: Document;
}

export interface ManagedIdleScheduleOptions {
  readonly isAlreadyActive?: () => boolean;
  readonly onInject: () => void;
  readonly postLoadDelayMs?: number;
  readonly idleTimeoutMs: number;
  readonly fallbackDelayMs?: number;
  readonly vtRetryDelayMs?: number;
  readonly wakeOnInteraction?: boolean;
  readonly wakeOnBeforeSwap?: boolean;
}

export interface ManagedScheduleController {
  readonly schedule: () => void;
  readonly reset: () => void;
}

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

type AstroBeforeSwapLikeEvent = Event & {
  newDocument?: Document;
};

const PERSIST_ATTR = "data-astro-transition-persist";
const RUNTIME_PERSIST_SELECTOR = `[data-runtime-head-persist="true"][${PERSIST_ATTR}]`;
const INTERACTION_EVENTS = ["pointerdown", "keydown", "touchstart"] as const;

const beforeSwapWakeups = new Set<() => void>();
let persistenceBoundDoc: Document | null = null;

/**
 * 将活文档 `<head>` 中受管持久化节点同步为 `newDoc.head` 的一次性占位 `<meta>`
 *
 * Why: Astro `swapHeadElements(newDoc)` 命中同 ID 占位节点后会删除 `newDoc` 中的占位 `<meta>`
 * 并完整保留活文档中的原始 `<script>`，从而无副作用地兼容同壳层与跨壳层切页。
 */
export function syncPersistedRuntimeHeadNodes(newDoc: Document, currentDoc: Document = document): void {
  if (!currentDoc.head || !newDoc.head) return;

  for (const el of Array.from(currentDoc.head.querySelectorAll<HTMLElement>(RUNTIME_PERSIST_SELECTOR))) {
    const persistId = el.getAttribute(PERSIST_ATTR);
    if (!persistId) continue;

    const alreadyMatched = newDoc.head.querySelector(`[${PERSIST_ATTR}="${CSS.escape(persistId)}"]`);
    if (alreadyMatched) continue;

    const marker = newDoc.createElement("meta");
    marker.setAttribute(PERSIST_ATTR, persistId);
    newDoc.head.appendChild(marker);
  }
}

function handleAstroBeforeSwap(rawEvent: Event): void {
  // 先执行切页保底唤醒（如尚未完成 window.load 的 Umami），确保其注入的新节点立刻被下方持久化同步保护
  for (const wakeup of Array.from(beforeSwapWakeups)) {
    wakeup();
  }

  const newDoc = (rawEvent as AstroBeforeSwapLikeEvent).newDocument;
  if (newDoc) {
    syncPersistedRuntimeHeadNodes(newDoc, document);
  }
}

/**
 * 幂等绑定 ClientRouter `astro:before-swap` 持久化守护处理器
 */
export function ensureRuntimeHeadPersistence(doc: Document = document): void {
  if (typeof doc === "undefined" || persistenceBoundDoc === doc) return;
  if (persistenceBoundDoc) {
    persistenceBoundDoc.removeEventListener("astro:before-swap", handleAstroBeforeSwap);
  }
  doc.addEventListener("astro:before-swap", handleAstroBeforeSwap);
  persistenceBoundDoc = doc;
}

/**
 * 供测试重置全局持久化监听与唤醒队列
 */
export function resetRuntimeHeadPersistenceForTest(): void {
  beforeSwapWakeups.clear();
  if (persistenceBoundDoc) {
    persistenceBoundDoc.removeEventListener("astro:before-swap", handleAstroBeforeSwap);
    persistenceBoundDoc = null;
  }
}

/**
 * 幂等向 `<head>` 注入受管第三方脚本（自带跨切页持久化标记与防 `runScripts()` 二次执行标记）
 */
export function injectManagedHeadScript(options: ManagedHeadScriptOptions): HTMLScriptElement | null {
  const { selector, persistId, src, async = true, defer = false, dataset, onLoad, doc = document } = options;

  ensureRuntimeHeadPersistence(doc);

  const existing = doc.querySelector<HTMLScriptElement>(selector);
  if (existing) return existing;

  const head = doc.head;
  if (!head) return null;

  const script = doc.createElement("script");
  script.async = async;
  if (defer) {
    script.defer = true;
  }
  script.src = src;
  if (dataset) {
    for (const [key, value] of Object.entries(dataset)) {
      script.dataset[key] = value;
    }
  }
  script.dataset.astroTransitionPersist = persistId;
  script.dataset.runtimeHeadPersist = "true";
  // Why: Astro ClientRouter 的 `runScripts()` 会重新执行所有未带 `data-astro-exec=""` 的 `<script>`，
  // 必须显式标记为已执行，确保脚本跨切页存活且仅下载执行 1 次。
  script.dataset.astroExec = "";
  if (onLoad) {
    script.addEventListener("load", onLoad, { once: true });
  }
  head.appendChild(script);
  return script;
}

/**
 * 创建带 `window.load` 缓冲、首次交互唤醒、空闲调度与视图过渡避让的幂等脚本调度器
 */
export function createIdleScriptScheduler(options: ManagedIdleScheduleOptions): ManagedScheduleController {
  const {
    isAlreadyActive,
    onInject,
    postLoadDelayMs = 0,
    idleTimeoutMs,
    fallbackDelayMs = 0,
    vtRetryDelayMs = 320,
    wakeOnInteraction = false,
    wakeOnBeforeSwap = false,
  } = options;

  let scheduled = false;
  let idleArmed = false;
  let pendingDelayTimerId: number | null = null;
  let pendingTimerId: number | null = null;
  let pendingIdleHandle: number | null = null;
  let cleanupListeners: (() => void) | null = null;
  let beforeSwapCallback: (() => void) | null = null;

  const clearPending = (): void => {
    if (typeof window === "undefined") return;
    const win = window as IdleCapableWindow;

    if (pendingDelayTimerId !== null) {
      window.clearTimeout(pendingDelayTimerId);
      pendingDelayTimerId = null;
    }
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
    if (beforeSwapCallback) {
      beforeSwapWakeups.delete(beforeSwapCallback);
      beforeSwapCallback = null;
    }
  };

  const tryInject = (): void => {
    if (isAlreadyActive?.()) {
      clearPending();
      return;
    }

    // Why: 避让 290ms 共享元素飞行过渡帧，防止第三方脚本解析打断合成器动画
    if (document.documentElement.classList.contains("vt-cover-active")) {
      pendingTimerId = window.setTimeout(tryInject, vtRetryDelayMs);
      return;
    }

    clearPending();
    onInject();
  };

  const scheduleWhenIdle = (): void => {
    if (idleArmed) return;
    idleArmed = true;

    if (pendingDelayTimerId !== null) {
      window.clearTimeout(pendingDelayTimerId);
      pendingDelayTimerId = null;
    }

    const win = window as IdleCapableWindow;
    if (typeof win.requestIdleCallback === "function") {
      pendingIdleHandle = win.requestIdleCallback(tryInject, { timeout: idleTimeoutMs });
      return;
    }
    pendingTimerId = window.setTimeout(tryInject, fallbackDelayMs);
  };

  const armPostLoadBuffer = (): void => {
    if (idleArmed) return;
    if (postLoadDelayMs <= 0) {
      scheduleWhenIdle();
      return;
    }
    pendingDelayTimerId = window.setTimeout(() => {
      pendingDelayTimerId = null;
      scheduleWhenIdle();
    }, postLoadDelayMs);
  };

  return {
    schedule(): void {
      if (typeof window === "undefined" || typeof document === "undefined") return;
      ensureRuntimeHeadPersistence(document);
      if (scheduled) return;
      scheduled = true;
      idleArmed = false;

      if (wakeOnInteraction) {
        for (const eventName of INTERACTION_EVENTS) {
          window.addEventListener(eventName, scheduleWhenIdle, { once: true, passive: true });
        }
      }

      if (wakeOnBeforeSwap) {
        beforeSwapCallback = tryInject;
        beforeSwapWakeups.add(beforeSwapCallback);
      }

      if (document.readyState === "complete") {
        armPostLoadBuffer();
      } else {
        window.addEventListener("load", armPostLoadBuffer, { once: true });
      }

      cleanupListeners = () => {
        window.removeEventListener("load", armPostLoadBuffer);
        if (wakeOnInteraction) {
          for (const eventName of INTERACTION_EVENTS) {
            window.removeEventListener(eventName, scheduleWhenIdle);
          }
        }
      };
    },

    reset(): void {
      clearPending();
      scheduled = false;
      idleArmed = false;
    },
  };
}
