/**
 * Microsoft Clarity 供应商适配器（Post-Load LCP 缓冲 + 空闲分片激活）
 *
 * Why: Clarity 是 74.3 KB 全量 DOM 序列化录屏引擎，在首屏同步注入会争抢关键 CSS/LCP 带宽；
 * 借助共享 `script-lifecycle.ts` 在 `window.load` 后留出 LCP 稳定缓冲（首次交互立即唤醒），
 * 经 `requestIdleCallback` 且避让视图过渡帧后注入，并跨 ClientRouter 切页持久存活且仅执行 1 次。
 */

import {
  DEFAULT_CLARITY_IDLE_TIMEOUT_MS,
  DEFAULT_CLARITY_POST_LOAD_DELAY_MS,
  buildClarityTagUrl,
} from "../runtime/clarity-constants";
import {
  type ManagedScheduleController,
  createIdleScriptScheduler,
  injectManagedHeadScript,
} from "../runtime/script-lifecycle";

export interface ClarityLoaderOptions {
  projectId: string;
  tagUrl?: string;
  postLoadDelayMs?: number;
  idleTimeoutMs?: number;
}

const DEFAULT_FALLBACK_DELAY_MS = 1200;
const VT_RETRY_DELAY_MS = 360;
const CLARITY_SCRIPT_SELECTOR = "script[data-clarity-tag]";

let activeScheduler: ManagedScheduleController | null = null;

/**
 * 供单元/浏览器测试重置调度状态
 */
export function resetClarityLoaderForTest(): void {
  activeScheduler?.reset();
  activeScheduler = null;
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
 * 幂等向 `<head>` 注入 Clarity 官方标签脚本（自动标记跨 ClientRouter 切页持久化与防重执行）
 */
export function injectClarityScript(
  projectId: string,
  tagUrl: string = buildClarityTagUrl(projectId),
  doc: Document = document,
): HTMLScriptElement | null {
  if (typeof window !== "undefined" && (window.clarity?.v || window.clarity?.t)) {
    return doc.querySelector<HTMLScriptElement>(CLARITY_SCRIPT_SELECTOR);
  }

  ensureClarityQueue();
  return injectManagedHeadScript({
    selector: CLARITY_SCRIPT_SELECTOR,
    persistId: "analytics-clarity-tag",
    src: tagUrl,
    async: true,
    dataset: { clarityTag: projectId },
    doc,
  });
}

/**
 * 在 `window.load` + LCP 稳定缓冲后的空闲时段（或首次用户交互立即唤醒）激活 Clarity
 */
export function scheduleClarityLoader(options: ClarityLoaderOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  ensureClarityQueue();
  if (activeScheduler) return;

  const {
    projectId,
    tagUrl = buildClarityTagUrl(projectId),
    postLoadDelayMs = DEFAULT_CLARITY_POST_LOAD_DELAY_MS,
    idleTimeoutMs = DEFAULT_CLARITY_IDLE_TIMEOUT_MS,
  } = options;

  activeScheduler = createIdleScriptScheduler({
    isAlreadyActive: () =>
      Boolean(document.querySelector(CLARITY_SCRIPT_SELECTOR) || window.clarity?.v || window.clarity?.t),
    onInject: () => {
      injectClarityScript(projectId, tagUrl, document);
    },
    postLoadDelayMs,
    idleTimeoutMs,
    fallbackDelayMs: DEFAULT_FALLBACK_DELAY_MS,
    vtRetryDelayMs: VT_RETRY_DELAY_MS,
    wakeOnInteraction: true,
  });
  activeScheduler.schedule();
}
