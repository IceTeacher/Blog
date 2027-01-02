import { openImageInLightbox } from "@islands/media/lightbox/controller";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function makeSvgDataUri(label: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${color}"/><text x="20" y="60" font-size="32">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getLoadedFullSrcs(): string[] {
  return Array.from(document.querySelectorAll<HTMLImageElement>(".pswp img.pswp__img:not(.pswp__img--placeholder)"))
    .map((el) => el.getAttribute("src") ?? "")
    .filter((src) => src.includes("full-"));
}

describe("PhotoSwipe 灯箱单图按需原图加载与真实尺寸解析", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.querySelectorAll(".pswp").forEach((el) => el.remove());
  });

  afterEach(() => {
    document.querySelectorAll(".pswp").forEach((el) => el.remove());
    document.body.innerHTML = "";
  });

  it("点击多图中的第 2 张时，仅加载当前图原图；切换至下一张后才按需加载下一张原图", async () => {
    const thumbs = [0, 1, 2, 3].map((i) => makeSvgDataUri(`thumb-${i}`, "#cccccc"));
    const fulls = [0, 1, 2, 3].map((i) => makeSvgDataUri(`full-${i}`, "#336699"));

    document.body.innerHTML = `
      <div id="post-cover">
        <img src="${thumbs[0]}" data-full-src="${fulls[0]}" data-full-width="4000" data-full-height="3000" alt="cover" />
      </div>
      <div class="custom-md">
        <img src="${thumbs[1]}" data-full-src="${fulls[1]}" data-full-width="3200" data-full-height="2400" alt="body-1" />
        <img src="${thumbs[2]}" data-full-src="${fulls[2]}" data-full-width="3600" data-full-height="2700" alt="body-2" />
        <img src="${thumbs[3]}" data-full-src="${fulls[3]}" data-full-width="2800" data-full-height="2100" alt="body-3" />
      </div>
    `;

    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".custom-md img, #post-cover img"));
    await openImageInLightbox(imgs[1]!);

    // 等待 PhotoSwipe openingAnimationEnd（默认 333ms，期间会对 curr-1 / curr+1 尝试 setContent + updateLazy）
    await vi.waitFor(() => {
      expect(getLoadedFullSrcs()).toEqual([fulls[1]]);
    });
    // 动画彻底结束后再次确认：封面 imgs[0] 与后续 imgs[2]/imgs[3] 均未被预加载
    await new Promise((r) => setTimeout(r, 150));
    expect(getLoadedFullSrcs()).toEqual([fulls[1]]);

    // 按右方向键切至 imgs[2]：仅此时按需加载 imgs[2]，imgs[0] 与 imgs[3] 仍不得触发
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", keyCode: 39, bubbles: true }));
    await vi.waitFor(() => {
      const loaded = new Set(getLoadedFullSrcs());
      expect(loaded.has(fulls[2]!)).toBe(true);
    });

    const afterNext = new Set(getLoadedFullSrcs());
    expect(afterNext.has(fulls[1]!)).toBe(true);
    expect(afterNext.has(fulls[2]!)).toBe(true);
    expect(afterNext.has(fulls[0]!)).toBe(false);
    expect(afterNext.has(fulls[3]!)).toBe(false);
  });
});
