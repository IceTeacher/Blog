import { currentPageUrl, normalizeSameOriginReferrer } from "./page";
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

interface PageView {
  url: string;
  referrer: string;
  title: string;
}
const DEFAULT_UMAMI_IDLE_TIMEOUT_MS = 1500;
const VT_RETRY_DELAY_MS = 320;
const UMAMI_SCRIPT_SELECTOR = 'script[data-analytics-provider="umami"]';

let navigation: AbortController | null = null;
let activeScheduler: ManagedScheduleController | null = null;

/**
 * 供测试重置加载调度状态
 */
export function resetUmamiLoaderForTest(): void {
  activeScheduler?.reset();
  activeScheduler = null;

  navigation?.abort();
  navigation = null;
}

/** 仅由 Astro 完成换页后提交 PV，避免 SDK 同时监听 pushState 和 replaceState。 */
function observePageViews(signal: AbortSignal) {
  // SDK 仅在 window.umami 为空时安装自身。加载前只保存页面快照，避免占用它的全局变量。
  const pending: PageView[] = [];
  let previous = "";
  const flush = () => {
    const api = window.umami;
    if (!api || signal.aborted) return;
    for (const page of pending.splice(0)) {
      void api.track((defaults: Record<string, unknown>) => ({ ...defaults, ...page }));
    }
  };
  const capture = () => {
    const url = currentPageUrl();
    if (url === previous) return;
    pending.push({
      url,
      title: document.title,
      referrer: normalizeSameOriginReferrer(previous || document.referrer, location.origin),
    });
    previous = url;
    flush();
  };
  document.addEventListener("astro:page-load", capture, { signal });
  capture();
  return flush;
}

/** 空闲时加载 SDK，切页时提前唤醒，脚本和页面监听均只安装一次。 */
export function scheduleUmamiLoader(options: UmamiLoaderOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined" || activeScheduler) return;
  const { src, websiteId, idleTimeoutMs = DEFAULT_UMAMI_IDLE_TIMEOUT_MS } = options;
  const controller = new AbortController();
  navigation = controller;
  const flush = observePageViews(controller.signal);
  activeScheduler = createIdleScriptScheduler({
    isAlreadyActive: () => Boolean(document.querySelector(UMAMI_SCRIPT_SELECTOR)),
    onInject: () => {
      const script = injectManagedHeadScript({
        selector: UMAMI_SCRIPT_SELECTOR,
        persistId: "analytics-umami",
        src,
        async: true,
        defer: true,
        dataset: { websiteId, analyticsProvider: "umami", autoTrack: "false" },
        onLoad: flush,
      });
      // 加载被拦截后停止记录，避免在长时间浏览期间积累无法发送的快照。
      script?.addEventListener("error", () => controller.abort(), { once: true });
    },
    idleTimeoutMs,
    fallbackDelayMs: 0,
    vtRetryDelayMs: VT_RETRY_DELAY_MS,
    wakeOnBeforeSwap: true,
  });
  activeScheduler.schedule();
}
