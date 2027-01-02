import { initUmamiWebVitalsBridge } from "@modules/analytics/providers/umami-web-vitals";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("停留超过十秒仍采集交互，换页和隐藏各结算一次，零布局偏移保留为零", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const location = new URL("https://example.test/a/#toc");
  const doc = Object.assign(new EventTarget(), { title: "A", referrer: "", visibilityState: "visible" });
  const win = Object.assign(new EventTarget(), { location, screen: { width: 960, height: 700 } });
  const send = vi.fn(async (_url: string, _options: RequestInit) => new Response());
  const interactions: Partial<PerformanceEventTiming>[] = [];
  class Observer {
    static supportedEntryTypes = ["event", "layout-shift"];
    type?: string;
    observe(options: PerformanceObserverInit) {
      this.type = options.type;
    }
    takeRecords() {
      return this.type === "event" ? interactions.splice(0) : [];
    }
  }
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", location);
  vi.stubGlobal("PerformanceObserver", Observer);
  vi.stubGlobal("fetch", send);
  initUmamiWebVitalsBridge({ websiteId: "test", apiEndpoint: "https://example.test/api/send" });
  doc.dispatchEvent(new Event("astro:page-load"));
  vi.advanceTimersByTime(15_000);
  expect(send).not.toHaveBeenCalled();
  interactions.push({ interactionId: 1, duration: 152, startTime: 12400 });
  doc.dispatchEvent(new Event("astro:before-swap"));
  location.href = "https://example.test/b/";
  doc.title = "B";
  doc.dispatchEvent(new Event("astro:page-load"));
  vi.advanceTimersByTime(1000);
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  win.dispatchEvent(new Event("pagehide"));
  expect(send.mock.calls.map(([, options]) => JSON.parse(String(options.body)).payload)).toEqual([
    expect.objectContaining({ title: "A", url: "https://example.test/a/", cls: 0, inp: 152, duration: 15_000 }),
    expect.objectContaining({ title: "B", referrer: "/a/", cls: 0, duration: 1000 }),
  ]);
});
