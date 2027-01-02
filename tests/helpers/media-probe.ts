/** 在页面内逐项检查真实可见像素及播放进度；函数需要可独立序列化给 page.evaluate。 */
export async function inspectMedia({ count, timeout = 8000 }: { count: number; timeout?: number }) {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(".custom-md img, .custom-md video")).slice(0, count);
  const probe = document.createElement("video");
  const supportsMp4 = probe.canPlayType('video/mp4; codecs="avc1.42E01E"') !== "";
  const failures: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]!;
    el.scrollIntoView({ behavior: "instant", block: "center" });
    const deadline = Date.now() + timeout;
    if (el.tagName === "IMG") {
      const img = el as HTMLImageElement;
      while (!(img.complete && img.naturalWidth > 0) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 80));
      }
      if (img.complete && img.naturalWidth > 0) {
        try {
          await img.decode();
        } catch {
          failures.push("解码失败 " + img.src);
          continue;
        }
        while (
          Date.now() < deadline &&
          (img.closest('[data-img-shimmer="loading"]') ||
            !img.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        )
          await new Promise((r) => setTimeout(r, 50));
        if (
          img.closest('[data-img-shimmer="loading"],[data-img-shimmer="error"]') ||
          !img.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          failures.push("图片仍不可见 " + img.src);
      }
      if (!(img.complete && img.naturalWidth > 0)) {
        failures.push(`img#${i}(${img.src}): complete=${img.complete}, nw=${img.naturalWidth}`);
      }
    } else if (!supportsMp4) {
      failures.push("当前浏览器未提供 MP4 解码能力");
    } else {
      const video = el as HTMLVideoElement;
      const at = video.currentTime;
      while (
        !video.error &&
        (video.readyState < 2 || video.currentTime === at || video.paused) &&
        Date.now() < deadline
      ) {
        await new Promise((r) => setTimeout(r, 80));
      }
      if (
        video.error ||
        video.readyState < 2 ||
        video.paused ||
        video.currentTime === at ||
        !video.videoWidth ||
        !video.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      ) {
        failures.push(
          `video#${i}(${video.currentSrc || video.src}): time=${video.currentTime}, rs=${video.readyState}, ns=${video.networkState}`,
        );
      }
    }
  }
  return { failures };
}
