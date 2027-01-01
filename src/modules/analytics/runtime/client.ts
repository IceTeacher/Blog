import { scheduleUmamiLoader } from "../providers/umami";
import { initUmamiWebVitalsBridge } from "../providers/umami-web-vitals";
import type { AnalyticsRuntimePayload } from "../types";
import { shouldRunAnalyticsOnHost } from "./host";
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
    const clarityPayload = payload.clarity;
    // Why: 在异步导入 Clarity 调度器期间先记录首次人类交互，模块就绪后立即消费该状态，避免首次交互丢失唤醒。
    let interactedDuringLoad = false;
    const earlyEvents = ["pointerdown", "keydown", "touchstart"] as const;
    const markEarlyInteraction = () => {
      interactedDuringLoad = true;
    };
    for (const eventName of earlyEvents) {
      window.addEventListener(eventName, markEarlyInteraction, { once: true, passive: true });
    }

    // Why: 仅在明确配置了 Clarity 项目 ID 时动态导入其调度器，生产环境关闭 Clarity 时首屏零 Clarity 字节。
    void import("../providers/clarity")
      .then(({ scheduleClarityLoader }) => {
        for (const eventName of earlyEvents) {
          window.removeEventListener(eventName, markEarlyInteraction);
        }
        scheduleClarityLoader({
          projectId: clarityPayload.projectId,
          tagUrl: clarityPayload.tagUrl,
          postLoadDelayMs: interactedDuringLoad ? 0 : clarityPayload.postLoadDelayMs,
          idleTimeoutMs: clarityPayload.idleTimeoutMs,
        });
      })
      .catch(() => {
        for (const eventName of earlyEvents) {
          window.removeEventListener(eventName, markEarlyInteraction);
        }
      });
  }
}

initAnalyticsClient();
