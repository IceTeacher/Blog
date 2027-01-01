import { registerMediaVideo, type MediaVideoElement } from "@modules/markdown-nodes/media/runtime/video-element";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

registerMediaVideo();

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("<media-video> 展示型视频视口懒播与减弱动态降级", () => {
  it("进入视口时静音播放，离开视口时立即暂停释放解码资源", () => {
    document.body.innerHTML = `
      <media-video data-showcase="true">
        <video muted loop playsinline preload="metadata"></video>
      </media-video>
    `;

    const host = document.querySelector<MediaVideoElement>("media-video")!;
    const video = host.querySelector<HTMLVideoElement>("video")!;
    const playSpy = vi.spyOn(video, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(video, "pause").mockImplementation(() => {});
    let paused = true;
    Object.defineProperty(video, "paused", {
      get: () => paused,
      configurable: true,
    });

    host.handleIntersection(true);
    expect(video.muted).toBe(true);
    expect(playSpy).toHaveBeenCalledTimes(1);

    paused = false;
    host.handleIntersection(false);
    expect(pauseSpy).toHaveBeenCalledTimes(1);
  });

  it("在 prefers-reduced-motion: reduce 模式下禁止自动播放并回退展示原生 controls", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );

    document.body.innerHTML = `
      <media-video data-showcase="true">
        <video muted loop playsinline preload="none"></video>
      </media-video>
    `;

    const host = document.querySelector<MediaVideoElement>("media-video")!;
    const video = host.querySelector<HTMLVideoElement>("video")!;
    const playSpy = vi.spyOn(video, "play").mockResolvedValue(undefined);

    host.handleIntersection(true);
    expect(playSpy).not.toHaveBeenCalled();
    expect(video.controls).toBe(true);
    expect(video.preload).toBe("metadata");
  });
});
