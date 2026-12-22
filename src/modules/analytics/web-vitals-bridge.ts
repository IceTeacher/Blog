/**
 * 主线程被动式 Web Vitals 采集桥接器（为 Partytown Worker 中的 Umami 补齐真实性能指标）
 *
 * Why: Partytown Web Worker 内的 `WorkerGlobalScope.PerformanceObserver` 不支持
 * `navigation` / `paint` / `largest-contentful-paint` / `layout-shift` / `event` 等 Window 渲染条目，
 * 导致 Umami 原生 `data-performance="true"` 在 Worker 内静默丢失 `lcp` / `cls` / `inp`，
 * 并触发 Chromium `Deprecated API for given entry type.` 警告。
 * 同时 Umami 原生监听 `history.pushState` 结算旧页性能时，`document.title` 往往已被新页覆盖。
 * 本模块仅使用纯被动 `PerformanceObserver({ buffered: true })`（零 DOM 读写、零强制同步布局），
 * 在 `astro:before-swap` 标题改写前锁定旧页真实 `{ url, title, referrer }` 并低优先级上报。
 */

export interface PageVitalSnapshot {
  url: string;
  title: string;
  referrer: string;
  startTime: number;
  isInitialLoad: boolean;
  ttfb?: number;
  fcp?: number;
  lcp?: number;
  cls?: number;
  inp?: number;
  flushed: boolean;
}

export interface UmamiPerformancePayload {
  type: "performance";
  payload: {
    website: string;
    screen: string;
    language: string;
    title: string;
    hostname: string;
    url: string;
    referrer: string;
    ttfb?: number;
    fcp?: number;
    lcp?: number;
    cls?: number;
    inp?: number;
    duration: number;
  };
}

export interface UmamiWebVitalsOptions {
  websiteId: string;
  apiEndpoint: string;
  flushDelayMs?: number;
}

interface LayoutShiftLikeEntry extends PerformanceEntry {
  hadRecentInput?: boolean;
  value?: number;
}

interface EventTimingLikeEntry extends PerformanceEntry {
  interactionId?: number;
}

interface NavigationLikeEntry extends PerformanceEntry {
  activationStart?: number;
  responseStart?: number;
}

const BRIDGE_KEY = "__rainafterUmamiVitalsBridgeInitialized";
const DEFAULT_FLUSH_DELAY_MS = 10_000;

/**
 * 与 Umami 官方算法一致地从交互峰值表计算 P98 INP（ms）
 */
export function computeInpFromInteractions(
  durations: ReadonlyMap<number, number> | Readonly<Record<string, number>>,
): number | undefined {
  const values = durations instanceof Map ? Array.from(durations.values()) : Object.values(durations);
  if (values.length === 0) return undefined;

  const sorted = values.toSorted((a, b) => b - a);
  const index = Math.floor(0.02 * Math.max(sorted.length, 10));
  return sorted[Math.min(index, sorted.length - 1)];
}

/**
 * 归一化同源来源路径（与 Umami 官方 script.js 的 referrer 处理规则一致）
 */
export function normalizeSameOriginReferrer(referrer: string, origin: string): string {
  if (!referrer) return "";
  if (referrer === origin || referrer.startsWith(`${origin}/`)) {
    return referrer.slice(origin.length);
  }
  return referrer;
}

/**
 * 构造发送至 Umami `/api/send` 的标准性能信标载荷
 */
export function buildUmamiPerformanceBody(
  websiteId: string,
  snapshot: PageVitalSnapshot,
  meta: { screen: string; language: string; hostname: string; nowMs: number },
): UmamiPerformancePayload {
  return {
    type: "performance",
    payload: {
      website: websiteId,
      screen: meta.screen,
      language: meta.language,
      title: snapshot.title,
      hostname: meta.hostname,
      url: snapshot.url,
      referrer: snapshot.referrer,
      ...(snapshot.ttfb !== undefined ? { ttfb: snapshot.ttfb } : {}),
      ...(snapshot.fcp !== undefined ? { fcp: snapshot.fcp } : {}),
      ...(snapshot.lcp !== undefined ? { lcp: snapshot.lcp } : {}),
      ...(snapshot.cls !== undefined ? { cls: snapshot.cls } : {}),
      ...(snapshot.inp !== undefined ? { inp: snapshot.inp } : {}),
      duration: Math.max(0, Math.round(meta.nowMs - snapshot.startTime)),
    },
  };
}

function isUmamiDisabled(): boolean {
  try {
    return Boolean(window.localStorage.getItem("umami.disabled"));
  } catch {
    return false;
  }
}

function createInitialSnapshot(): PageVitalSnapshot {
  return {
    url: window.location.href,
    title: document.title,
    referrer: normalizeSameOriginReferrer(document.referrer, window.location.origin),
    startTime: 0,
    isInitialLoad: true,
    flushed: false,
  };
}

function observePerformanceType(
  type: string,
  handler: (entry: PerformanceEntry) => void,
  extraOptions?: { durationThreshold?: number },
): PerformanceObserver | null {
  if (typeof PerformanceObserver === "undefined") return null;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        handler(entry);
      }
    });
    observer.observe({
      type,
      buffered: true,
      ...extraOptions,
    } as PerformanceObserverInit);
    return observer;
  } catch {
    return null;
  }
}

/**
 * 启动主线程被动式 Web Vitals 采集与切页精确结算桥接器（幂等单例）
 */
export function initUmamiWebVitalsBridge(options: UmamiWebVitalsOptions): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const store = window as unknown as Record<string, boolean>;
  if (store[BRIDGE_KEY]) return;
  store[BRIDGE_KEY] = true;

  const { websiteId, apiEndpoint, flushDelayMs = DEFAULT_FLUSH_DELAY_MS } = options;
  let activationStart = 0;
  let snapshot = createInitialSnapshot();
  let clsSessionValue = 0;
  let clsEntries: LayoutShiftLikeEntry[] = [];
  let interactionDurations = new Map<number, number>();
  let eventObserver: PerformanceObserver | null = null;
  let flushTimer: number | null = null;
  let hasSeenFirstPageLoad = false;

  const clearFlushTimer = () => {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const recordInteractions = (entries: readonly PerformanceEntry[]) => {
    for (const raw of entries) {
      const entry = raw as EventTimingLikeEntry;
      if (!entry.interactionId) continue;
      const prev = interactionDurations.get(entry.interactionId);
      if (prev === undefined || entry.duration > prev) {
        interactionDurations.set(entry.interactionId, entry.duration);
      }
    }
  };

  observePerformanceType("navigation", (raw) => {
    const entry = raw as NavigationLikeEntry;
    activationStart = entry.activationStart ?? 0;
    if (snapshot.isInitialLoad && typeof entry.responseStart === "number") {
      snapshot.ttfb = Math.max(entry.responseStart - activationStart, 0);
    }
  });

  observePerformanceType("paint", (entry) => {
    if (snapshot.isInitialLoad && entry.name === "first-contentful-paint") {
      snapshot.fcp = Math.max(entry.startTime - activationStart, 0);
    }
  });

  observePerformanceType("largest-contentful-paint", (entry) => {
    if (snapshot.isInitialLoad) {
      snapshot.lcp = Math.max(entry.startTime - activationStart, 0);
    }
  });

  observePerformanceType("layout-shift", (raw) => {
    const entry = raw as LayoutShiftLikeEntry;
    if (entry.hadRecentInput || typeof entry.value !== "number") return;

    const last = clsEntries[clsEntries.length - 1];
    const first = clsEntries[0];
    if (
      last &&
      first &&
      entry.startTime - last.startTime - last.duration < 1000 &&
      entry.startTime - first.startTime < 5000
    ) {
      clsSessionValue += entry.value;
      clsEntries.push(entry);
    } else {
      clsSessionValue = entry.value;
      clsEntries = [entry];
    }

    if (clsSessionValue > (snapshot.cls ?? 0)) {
      snapshot.cls = clsSessionValue;
    }
  });

  eventObserver = observePerformanceType("event", (entry) => recordInteractions([entry]), { durationThreshold: 40 });

  const flushSnapshot = () => {
    if (snapshot.flushed) return;
    snapshot.flushed = true;
    clearFlushTimer();

    if (isUmamiDisabled()) return;

    if (eventObserver && typeof eventObserver.takeRecords === "function") {
      recordInteractions(eventObserver.takeRecords());
    }
    const inp = computeInpFromInteractions(interactionDurations);
    if (inp !== undefined) {
      snapshot.inp = inp;
    }

    const body = buildUmamiPerformanceBody(websiteId, snapshot, {
      screen: `${window.screen.width}x${window.screen.height}`,
      language: navigator.language,
      hostname: window.location.hostname,
      nowMs: performance.now(),
    });

    try {
      void fetch(apiEndpoint, {
        method: "POST",
        keepalive: true,
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          "x-umami-website-id": websiteId,
          "x-umami-hostname": window.location.hostname,
        },
        body: JSON.stringify(body),
      }).catch(() => {});
    } catch {
      // 忽略离线或广告拦截导致的网络异常，避免污染控制台或业务流程
    }
  };

  const scheduleFlush = () => {
    clearFlushTimer();
    flushTimer = window.setTimeout(flushSnapshot, flushDelayMs);
  };

  scheduleFlush();

  // Why: 必须在 astro:before-swap 阶段结算旧页性能，此时 document.title 与 location.href 尚未被新页覆盖
  document.addEventListener("astro:before-swap", () => {
    flushSnapshot();
  });

  document.addEventListener("astro:page-load", () => {
    if (!hasSeenFirstPageLoad) {
      hasSeenFirstPageLoad = true;
      snapshot.title = document.title;
      return;
    }

    const previousUrl = snapshot.url;
    clsSessionValue = 0;
    clsEntries = [];
    interactionDurations = new Map<number, number>();
    snapshot = {
      url: window.location.href,
      title: document.title,
      referrer: normalizeSameOriginReferrer(previousUrl, window.location.origin),
      startTime: performance.now(),
      isInitialLoad: false,
      flushed: false,
    };
    scheduleFlush();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushSnapshot();
    }
  });

  window.addEventListener("pagehide", flushSnapshot);
}
