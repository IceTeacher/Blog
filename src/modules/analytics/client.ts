import { canUseInPlaceShellSwap } from "@islands/router-bridge";
import type { TransitionBeforeSwapEvent } from "astro:transitions/client";
import { scheduleClarityLoader } from "./clarity-loader";
import { shouldRunAnalyticsOnHost } from "./config";
import type { AnalyticsRuntimePayload } from "./types";
import { initUmamiWebVitalsBridge } from "./web-vitals-bridge";

/**
 * 统计子系统客户端协调入口（Clarity 空闲激活 + Umami Web Vitals 桥接 + Partytown 沙箱跨壳层保活）
 *
 * Why:
 * 1. 同壳层（MainGridLayout -> MainGridLayout）原地换页时，`document.body` 原地保留，
 *    Partytown 沙箱 `iframe` 无需任何 DOM 移动即可持续运行；
 * 2. 跨壳层换页（如 `/` <-> `/404/`）触发 Astro 默认 `swapBodyElement` 时，
 *    将沙箱 `iframe` 暂存到 `document.documentElement`（优先原生 `moveBefore` 不重载 iframe），
 *    并于 `astro:after-swap` 迁回新 `document.body`，避免 `@astrojs/partytown` 的缺陷导致 Worker 死亡。
 */

const CLIENT_KEY = "__rainafterAnalyticsClientInitialized";
const SANDBOX_KEY = "__rainafterPartytownSandboxKeepAliveBound";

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

function bindPartytownSandboxKeepAlive(partytownLib: string): void {
  const store = window as unknown as Record<string, boolean>;
  if (store[SANDBOX_KEY]) return;
  store[SANDBOX_KEY] = true;

  let stashedIframe: HTMLIFrameElement | null = null;
  const docEl = document.documentElement as HTMLElement & {
    moveBefore?: (node: Node, child: Node | null) => void;
  };

  const moveNode = (parent: Element, node: Element) => {
    if (typeof docEl.moveBefore === "function") {
      docEl.moveBefore.call(parent, node, null);
      return;
    }
    parent.appendChild(node);
  };

  document.addEventListener("astro:before-swap", (rawEvent) => {
    const event = rawEvent as TransitionBeforeSwapEvent;
    const newDoc = event.newDocument;
    if (!newDoc) return;

    // 原地壳层换页保留活文档 document.body，沙箱 iframe 原地存活无需搬移
    if (canUseInPlaceShellSwap(newDoc)) {
      stashedIframe = null;
      return;
    }

    const iframe = document.body.querySelector<HTMLIFrameElement>(`iframe[src*="${CSS.escape(partytownLib)}"]`);
    if (!iframe) {
      stashedIframe = null;
      return;
    }

    stashedIframe = iframe;
    moveNode(document.documentElement, iframe);
  });

  document.addEventListener("astro:after-swap", () => {
    if (!stashedIframe) return;
    const iframe = stashedIframe;
    stashedIframe = null;

    if (document.body && iframe.parentNode !== document.body) {
      moveNode(document.body, iframe);
    }
  });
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

  if (payload.umami) {
    // 沙箱 iframe 保活逻辑始终绑定，确保跨壳层换页时 Worker 容器零丢失
    bindPartytownSandboxKeepAlive(payload.partytownLib);
    if (allowAnalyticsOnHost && payload.umami.performance) {
      initUmamiWebVitalsBridge({
        websiteId: payload.umami.websiteId,
        apiEndpoint: payload.umami.apiEndpoint,
      });
    }
  }

  if (allowAnalyticsOnHost && payload.clarity) {
    scheduleClarityLoader({
      projectId: payload.clarity.projectId,
      tagUrl: payload.clarity.tagUrl,
      postLoadDelayMs: payload.clarity.postLoadDelayMs,
      idleTimeoutMs: payload.clarity.idleTimeoutMs,
    });
  }
}

initAnalyticsClient();
