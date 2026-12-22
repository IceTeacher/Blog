/**
 * Microsoft Clarity 空闲分片延迟加载调度器
 *
 * Why:
 * 1. Clarity 是全量 DOM 序列化录屏引擎（74.3 KB），在首屏 `<head>` 同步注入会争抢关键 CSS/LCP 带宽
 *    并增加约 5.8 倍主线程首屏 ScriptDuration；
 * 2. 在无 COEP 的博客站上若强行放入 Partytown，会被降级为 1,600+ 次同步 XHR 风暴，主线程总耗时反增 +93.7%；
 * 3. 在 `window.load` 后默认留出 1200ms LCP 稳定缓冲（用户首次交互立即唤醒），再经 `requestIdleCallback`
 *    且避开 `vt-cover-active` 共享元素视图过渡期注入，将移动端 4× CPU 首屏 TBT 与 LCP 干扰降至最低。
 */

import { DEFAULT_CLARITY_IDLE_TIMEOUT_MS, DEFAULT_CLARITY_POST_LOAD_DELAY_MS, buildClarityTagUrl } from "./config";

export interface ClarityLoaderOptions {
  projectId: string;
  tagUrl?: string;
  postLoadDelayMs?: number;
  idleTimeoutMs?: number;
}

const DEFAULT_FALLBACK_DELAY_MS = 1200;
const VT_RETRY_DELAY_MS = 360;

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

let scheduled = false;
let cleanupListeners: (() => void) | null = null;
let pendingDelayTimerId: number | null = null;
let pendingTimerId: number | null = null;
let pendingIdleHandle: number | null = null;

function clearPendingSchedule(): void {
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
}

/**
 * 供单元/浏览器测试重置调度状态
 */
export function resetClarityLoaderForTest(): void {
  clearPendingSchedule();
  scheduled = false;
}

/**
 * 幂等初始化 `window.clarity` 命令缓冲队列（保证脚本加载前的早期调用不丢失）
 */
export function ensureClarityQueue(win: Window = window): NonNullable<Window["clarity"]> {
  if (typeof win.clarity === "function") {
    win.clarity.q ??= [];
    return win.clarity;
  }

  const queueStub = ((...args: unknown[]) => {
    (queueStub.q ??= []).push(args);
  }) as NonNullable<Window["clarity"]>;
  queueStub.q = [];
  win.clarity = queueStub;
  return queueStub;
}

/**
 * 幂等向 `<head>` 注入 Clarity 官方标签脚本（自动标记防 ClientRouter 切页移除）
 */
export function injectClarityScript(
  projectId: string,
  tagUrl: string = buildClarityTagUrl(projectId),
  doc: Document = document,
): HTMLScriptElement | null {
  if (typeof window !== "undefined" && (window.clarity?.v || window.clarity?.t)) {
    return doc.querySelector<HTMLScriptElement>("script[data-clarity-tag]");
  }

  const existing = doc.querySelector<HTMLScriptElement>("script[data-clarity-tag]");
  if (existing) return existing;

  const head = doc.head;
  if (!head) return null;

  ensureClarityQueue();
  const script = doc.createElement("script");
  script.async = true;
  script.src = tagUrl;
  script.dataset.clarityTag = projectId;
  script.dataset.astroTransitionPersist = "analytics-clarity-tag";
  head.appendChild(script);
  return script;
}

/**
 * 在 `window.load` + LCP 稳定缓冲后的空闲时段（或首次用户交互立即唤醒）激活 Clarity，并主动避让视图过渡帧
 */
export function scheduleClarityLoader(options: ClarityLoaderOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  ensureClarityQueue();
  if (scheduled) return;
  scheduled = true;

  const {
    projectId,
    tagUrl = buildClarityTagUrl(projectId),
    postLoadDelayMs = DEFAULT_CLARITY_POST_LOAD_DELAY_MS,
    idleTimeoutMs = DEFAULT_CLARITY_IDLE_TIMEOUT_MS,
  } = options;
  const win = window as IdleCapableWindow;
  let idleArmed = false;

  const tryInject = (): void => {
    if (document.querySelector("script[data-clarity-tag]") || window.clarity?.v || window.clarity?.t) {
      clearPendingSchedule();
      return;
    }

    // Why: 避开 290ms 共享元素飞行过渡帧，防止 74KB 脚本评估打断合成器动画
    if (document.documentElement.classList.contains("vt-cover-active")) {
      pendingTimerId = window.setTimeout(tryInject, VT_RETRY_DELAY_MS);
      return;
    }

    clearPendingSchedule();
    injectClarityScript(projectId, tagUrl, document);
  };

  const scheduleWhenIdle = (): void => {
    if (idleArmed) return;
    idleArmed = true;

    if (pendingDelayTimerId !== null) {
      window.clearTimeout(pendingDelayTimerId);
      pendingDelayTimerId = null;
    }

    if (typeof win.requestIdleCallback === "function") {
      pendingIdleHandle = win.requestIdleCallback(tryInject, { timeout: idleTimeoutMs });
      return;
    }
    pendingTimerId = window.setTimeout(tryInject, DEFAULT_FALLBACK_DELAY_MS);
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

  const interactionEvents = ["pointerdown", "keydown", "touchstart"] as const;
  const onFirstInteraction = (): void => {
    scheduleWhenIdle();
  };

  for (const eventName of interactionEvents) {
    window.addEventListener(eventName, onFirstInteraction, { once: true, passive: true });
  }
  const onLoad = (): void => {
    armPostLoadBuffer();
  };

  if (document.readyState === "complete") {
    armPostLoadBuffer();
  } else {
    window.addEventListener("load", onLoad, { once: true });
  }

  cleanupListeners = () => {
    window.removeEventListener("load", onLoad);
    for (const eventName of interactionEvents) {
      window.removeEventListener(eventName, onFirstInteraction);
    }
  };
}
