import { currentPageUrl, normalizeSameOriginReferrer } from "./page";
/**
 * Umami 专属主线程被动式 Web Vitals 采集桥接器
 *
 * Why: Umami 原生 `data-performance="true"` 在监听 `history.pushState` 结算旧页性能时，
 * Astro `<ClientRouter />` 往往已将 `document.title` 覆盖为新页标题，导致性能归因串页；
 * 本模块仅使用纯被动 `PerformanceObserver({ buffered: true })`（零 DOM 读写、零强制同步布局），
 * 在 `astro:before-swap` 标题改写前锁定旧页真实 `{ url, title, referrer }` 及完整 `ttfb/fcp/lcp/cls/inp` 并低优先级上报。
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
    url: currentPageUrl(),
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

  const { websiteId, apiEndpoint } = options;
  let activationStart = 0;
  let snapshot = createInitialSnapshot();
  let clsSessionValue = 0;
  let clsEntries: LayoutShiftLikeEntry[] = [];
  let interactionDurations = new Map<number, number>();
  let eventObserver: PerformanceObserver | null = null;
  const recordInteractions = (entries: readonly PerformanceEntry[]) => {
    for (const raw of entries) {
      const entry = raw as EventTimingLikeEntry;
      if (entry.startTime < snapshot.startTime || !entry.interactionId) continue;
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

  const supportsCls =
    typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("layout-shift");
  if (supportsCls) snapshot.cls = 0;
  const recordShift = (raw: PerformanceEntry) => {
    if (raw.startTime < snapshot.startTime) return;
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
  };
  const shiftObserver = supportsCls ? observePerformanceType("layout-shift", recordShift) : null;

  eventObserver = observePerformanceType("event", (entry) => recordInteractions([entry]), { durationThreshold: 40 });

  const flushSnapshot = () => {
    if (snapshot.flushed) return;
    snapshot.flushed = true;

    if (isUmamiDisabled()) return;

    for (const entry of shiftObserver?.takeRecords() ?? []) recordShift(entry);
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

  // Why: 必须在 astro:before-swap 阶段结算旧页性能，此时 document.title 与 location.href 尚未被新页覆盖
  document.addEventListener("astro:before-swap", () => {
    flushSnapshot();
  });

  document.addEventListener("astro:page-load", () => {
    if (currentPageUrl() === snapshot.url && !snapshot.flushed) {
      snapshot.title = document.title;
      return;
    }

    flushSnapshot();
    const previousUrl = snapshot.url;
    clsSessionValue = 0;
    clsEntries = [];
    interactionDurations = new Map<number, number>();
    snapshot = {
      url: currentPageUrl(),
      title: document.title,
      referrer: normalizeSameOriginReferrer(previousUrl, window.location.origin),
      startTime: performance.now(),
      ...(supportsCls ? { cls: 0 } : {}),
      isInitialLoad: false,
      flushed: false,
    };
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushSnapshot();
    }
  });

  window.addEventListener("pagehide", flushSnapshot);
}
