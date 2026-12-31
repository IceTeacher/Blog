import { shouldRunAnalyticsOnHost } from "../config";
import { scheduleClarityLoader } from "../providers/clarity";
import { scheduleUmamiLoader } from "../providers/umami";
import { initUmamiWebVitalsBridge } from "../providers/umami-web-vitals";
import type { AnalyticsRuntimePayload } from "../types";
import { ensureRuntimeHeadPersistence } from "./script-lifecycle";

/**
 * 统计子系统客户端总协调入口（Umami 空闲异步注入 + Clarity 空闲激活 + Umami Web Vitals 桥接）
 */

const CLIENT_KEY = "__rainafterAnalyticsClientInitialized";

function readAnalyticsPayload(): AnalyticsRuntimePayload | null {
  const el = document.getElementById("analytics-runtime-config");
  const raw = el?.textContent?.trim();
  if (!raw) return null;

  try {
    return JSON.parse(raw) as AnalyticsRuntimePayload;
  } catch {
    return null;
  }
}

export function initAnalyticsClient(): void {
  if (typeof window === "undefined") return;
  const store = window as unknown as Record<string, boolean>;
  if (store[CLIENT_KEY]) return;

  const payload = readAnalyticsPayload();
  if (!payload) return;
  store[CLIENT_KEY] = true;

  const allowAnalyticsOnHost = shouldRunAnalyticsOnHost(
    window.location.hostname,
    Boolean(window.rainafterEnableLocalAnalytics),
  );
  if (!allowAnalyticsOnHost) return;

  ensureRuntimeHeadPersistence(document);

  if (payload.umami) {
    scheduleUmamiLoader({
      src: payload.umami.src,
      websiteId: payload.umami.websiteId,
    });
    if (payload.umami.performance) {
      initUmamiWebVitalsBridge({
        websiteId: payload.umami.websiteId,
        apiEndpoint: payload.umami.apiEndpoint,
      });
    }
  }

  if (payload.clarity) {
    scheduleClarityLoader({
      projectId: payload.clarity.projectId,
      tagUrl: payload.clarity.tagUrl,
      postLoadDelayMs: payload.clarity.postLoadDelayMs,
      idleTimeoutMs: payload.clarity.idleTimeoutMs,
    });
  }
}

initAnalyticsClient();
