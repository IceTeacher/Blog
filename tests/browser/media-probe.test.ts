import { afterEach, it, expect, vi } from "vitest";
import { inspectMedia } from "../helpers/media-probe";
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
it.each([
  [0, true],
  [1, false],
  [4, true],
  [4, false],
])("视频停滞时识别 readyState=%i paused=%s", async (readyState, paused) => {
  document.body.innerHTML = '<div class="custom-md"><video></video></div>';
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
  Object.defineProperties(document.querySelector("video")!, {
    readyState: { value: readyState },
    paused: { value: paused },
    videoWidth: { value: 160 },
  });
  expect((await inspectMedia({ count: 1, timeout: 0 })).failures[0]).toContain("video#0");
});
it("损坏图片与未解除占位的已解码图片均失败", async () => {
  document.body.innerHTML =
    '<div class="custom-md"><img src="data:image/png;base64,AAAA"><span data-img-shimmer="loading"><img></span></div>';
  const images = document.querySelectorAll("img");
  images[1]!.src = document.createElement("canvas").toDataURL();
  await images[1]!.decode();
  expect((await inspectMedia({ count: 2, timeout: 0 })).failures).toHaveLength(2);
});
