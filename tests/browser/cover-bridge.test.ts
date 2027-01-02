import { openImageInLightbox } from "@islands/media/lightbox/controller";
import { syncImagesInRoot } from "@islands/media/loading/loader";
import {
  COVER_BRIDGE_ATTR,
  findDecodedCoverMedia,
  findPrimaryCoverImage,
  mountCoverBridge,
} from "@islands/transitions/post/cover-bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function makeSvgDataUri(label: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${color}"/><text x="20" y="60" font-size="32">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function createLoadedImg(src: string): Promise<HTMLImageElement> {
  const img = document.createElement("img");
  img.src = src;
  document.body.appendChild(img);
  if (!img.complete || img.naturalWidth === 0) {
    await new Promise<void>((resolve, reject) => {
      img.addEventListener("load", () => resolve(), { once: true });
      img.addEventListener("error", () => reject(new Error("svg load failed")), { once: true });
    });
  }
  return img;
}

describe("封面共享过渡零拷贝桥接生命周期与灯箱隔离", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.querySelectorAll(".pswp").forEach((el) => el.remove());
  });

  afterEach(() => {
    document.querySelectorAll(".pswp").forEach((el) => el.remove());
    document.body.innerHTML = "";
  });

  it("目标高清图未就绪时挂载源图桥接，高清图 load + decode 完成后自动接棒并移除桥接节点", async () => {
    const sourceImg = await createLoadedImg(makeSvgDataUri("thumb", "#e61e1e"));
    const targetWrap = document.createElement("div");
    targetWrap.id = "post-cover";
    targetWrap.dataset.imgShimmer = "loading";

    const targetImg = document.createElement("img");
    targetImg.style.objectPosition = "center top";
    targetWrap.appendChild(targetImg);
    document.body.appendChild(targetWrap);

    const ready = mountCoverBridge(targetWrap, sourceImg);
    expect(ready).toBe(true);
    expect(targetWrap.dataset.imgShimmer).toBe("loaded");
    expect(sourceImg.parentElement).toBe(targetWrap);
    expect(sourceImg.getAttribute(COVER_BRIDGE_ATTR)).toBe("true");
    expect(sourceImg.getAttribute("aria-hidden")).toBe("true");
    expect(sourceImg.style.objectPosition).toBe("center top");
    expect(targetImg.dataset.vtCoverUpgrading).toBe("true");
    expect(findPrimaryCoverImage(targetWrap)).toBe(targetImg);

    // 模拟高清图尚在升级中时用户快速折返：应能回退复用已解码桥接节点
    const decodedDuringUpgrade = findDecodedCoverMedia(targetWrap);
    expect(decodedDuringUpgrade?.img).toBe(sourceImg);
    expect(decodedDuringUpgrade?.node).toBe(sourceImg);

    // 模拟高清图加载完成，并验证成功后已解绑 error 监听（后续派发 error 不会误置 upgradeError）
    targetImg.src = makeSvgDataUri("detail", "#1e3ce6");
    await vi.waitFor(() => {
      expect(targetImg.dataset.vtCoverUpgrading).toBeUndefined();
      expect(targetWrap.querySelector(`[${COVER_BRIDGE_ATTR}]`)).toBeNull();
    });
    expect(findDecodedCoverMedia(targetWrap)?.img).toBe(targetImg);
    targetImg.dispatchEvent(new Event("error"));
    expect(targetImg.dataset.vtCoverUpgradeError).toBeUndefined();
  });

  it("主图已触发 load 但 decode() 尚未完成时快速折返，应复用可见桥接图而非隐身中的 upgrading 主图", async () => {
    const sourceImg = await createLoadedImg(makeSvgDataUri("visible-thumb", "#e61e1e"));
    const detailWrap = document.createElement("div");
    detailWrap.id = "post-cover";
    detailWrap.dataset.imgShimmer = "loading";

    const detailImg = document.createElement("img");
    let releaseDecode!: () => void;
    detailImg.decode = () =>
      new Promise<void>((resolve) => {
        releaseDecode = resolve;
      });
    detailWrap.appendChild(detailImg);
    document.body.appendChild(detailWrap);

    expect(mountCoverBridge(detailWrap, sourceImg)).toBe(true);

    // 触发真实 load，使 detailImg.complete && naturalWidth > 0，但 decode() 仍挂起，vtCoverUpgrading 仍为 "true"
    detailImg.src = makeSvgDataUri("slow-decode-hd", "#1e3ce6");
    await vi.waitFor(() => {
      expect(detailImg.complete && detailImg.naturalWidth > 0).toBe(true);
    });
    expect(detailImg.dataset.vtCoverUpgrading).toBe("true");

    // 此时快速折返：选源必须跳过 upgrading 主图，回退复用当前可见的 sourceImg 桥接图
    const pickedForExit = findDecodedCoverMedia(detailWrap);
    expect(pickedForExit?.img).toBe(sourceImg);
    expect(pickedForExit?.node).toBe(sourceImg);

    const listWrap = document.createElement("div");
    listWrap.dataset.imgShimmer = "loading";
    const listImg = document.createElement("img");
    listWrap.appendChild(listImg);
    document.body.appendChild(listWrap);

    expect(mountCoverBridge(listWrap, pickedForExit?.node ?? null)).toBe(true);
    expect(sourceImg.parentElement).toBe(listWrap);
    expect(sourceImg.dataset.vtCoverUpgrading).toBeUndefined();
    expect(getComputedStyle(sourceImg).opacity).toBe("1");

    releaseDecode();
  });

  it("目标高清图加载失败时保留已解码桥接底图并隐藏破损主图，避免裂图", async () => {
    const sourceImg = await createLoadedImg(makeSvgDataUri("thumb-fallback", "#e61e1e"));
    const targetWrap = document.createElement("div");
    targetWrap.id = "post-cover";
    targetWrap.dataset.imgShimmer = "loading";

    const targetImg = document.createElement("img");
    targetWrap.appendChild(targetImg);
    document.body.appendChild(targetWrap);

    expect(mountCoverBridge(targetWrap, sourceImg)).toBe(true);
    targetImg.dispatchEvent(new Event("error"));

    expect(targetImg.dataset.vtCoverUpgrading).toBeUndefined();
    expect(targetImg.dataset.vtCoverUpgradeError).toBe("true");
    expect(sourceImg.parentElement).toBe(targetWrap);
  });

  it("源图与目标图均未解码时不误标就绪且保持原扫光占位", () => {
    const unloadedSource = document.createElement("img");
    const targetWrap = document.createElement("div");
    targetWrap.id = "post-cover";
    targetWrap.dataset.imgShimmer = "loading";
    targetWrap.appendChild(document.createElement("img"));
    document.body.appendChild(targetWrap);

    expect(mountCoverBridge(targetWrap, unloadedSource)).toBe(false);
    expect(targetWrap.dataset.imgShimmer).toBe("loading");
    expect(targetWrap.querySelector(`[${COVER_BRIDGE_ATTR}]`)).toBeNull();
  });

  it("桥接节点存续期内打开 PhotoSwipe 灯箱时不应把桥接图计为重复幻灯片", async () => {
    const sourceImg = await createLoadedImg(makeSvgDataUri("thumb-bridge", "#e61e1e"));
    const bodyThumb = makeSvgDataUri("body-1", "#33aa66");
    const fullCover = makeSvgDataUri("full-cover", "#1e3ce6");
    const fullBody = makeSvgDataUri("full-body", "#226688");

    document.body.innerHTML = `
      <div id="post-cover" data-img-shimmer="loading">
        <img data-full-src="${fullCover}" data-full-width="4000" data-full-height="3000" alt="cover" />
      </div>
      <div class="custom-md">
        <img src="${bodyThumb}" data-full-src="${fullBody}" data-full-width="3200" data-full-height="2400" alt="body" />
      </div>
    `;

    const coverWrap = document.getElementById("post-cover")!;
    expect(mountCoverBridge(coverWrap, sourceImg)).toBe(true);
    expect(coverWrap.querySelectorAll("img").length).toBe(2);

    const bodyImg = document.querySelector<HTMLImageElement>(".custom-md img")!;
    await openImageInLightbox(bodyImg);

    await vi.waitFor(() => {
      const counter = document.querySelector(".pswp__counter")?.textContent?.trim();
      expect(counter).toBe("2 / 2");
    });
  });

  it("本地 <picture> 源图应整块迁移桥接并在高清图到达后完整清理", async () => {
    const picture = document.createElement("picture");
    const source = document.createElement("source");
    source.type = "image/svg+xml";
    source.srcset = makeSvgDataUri("pic-source", "#cc4422");
    const picImg = document.createElement("img");
    picImg.src = makeSvgDataUri("pic-fallback", "#cc4422");
    picture.append(source, picImg);
    document.body.appendChild(picture);

    if (!picImg.complete || picImg.naturalWidth === 0) {
      await new Promise<void>((resolve) => {
        picImg.addEventListener("load", () => resolve(), { once: true });
      });
    }

    const sourceContainer = document.createElement("div");
    sourceContainer.appendChild(picture);
    document.body.appendChild(sourceContainer);

    const decoded = findDecodedCoverMedia(sourceContainer);
    expect(decoded?.node).toBe(picture);

    const targetWrap = document.createElement("div");
    targetWrap.id = "post-cover";
    targetWrap.dataset.imgShimmer = "loading";
    const targetImg = document.createElement("img");
    targetWrap.appendChild(targetImg);
    document.body.appendChild(targetWrap);

    expect(mountCoverBridge(targetWrap, decoded?.node ?? null)).toBe(true);
    expect(picture.parentElement).toBe(targetWrap);
    expect(picture.getAttribute(COVER_BRIDGE_ATTR)).toBe("true");
    expect(picImg.getAttribute(COVER_BRIDGE_ATTR)).toBe("true");
    expect(findPrimaryCoverImage(targetWrap)).toBe(targetImg);

    targetImg.src = makeSvgDataUri("pic-detail", "#2244cc");
    await vi.waitFor(() => {
      expect(targetWrap.querySelector("picture")).toBeNull();
      expect(targetImg.dataset.vtCoverUpgrading).toBeUndefined();
    });
  });

  it("loader 在响应式 srcset 列表卡片返回时应命中 80ms 宽限期，超时仍未完成则恢复扫光占位", async () => {
    const thumb320 = makeSvgDataUri("card-320", "#dd3333");
    const fallback640 = makeSvgDataUri("card-640", "#bb2222");

    const firstCard = document.createElement("article");
    firstCard.dataset.vtPost = "grace-test";
    const firstWrap = document.createElement("div");
    firstWrap.dataset.imgShimmer = "loading";
    const firstImg = document.createElement("img");
    firstImg.src = fallback640;
    firstImg.srcset = `${thumb320} 320w, ${fallback640} 640w`;
    firstWrap.appendChild(firstImg);
    firstCard.appendChild(firstWrap);
    document.body.appendChild(firstCard);

    if (!firstImg.complete || firstImg.naturalWidth === 0) {
      await new Promise<void>((resolve) => {
        firstImg.addEventListener("load", () => resolve(), { once: true });
      });
    }
    syncImagesInRoot(firstCard);
    expect(firstWrap.dataset.imgShimmer).toBe("loaded");

    // 模拟返回列表页后新挂载的未完成卡片（仅带 640w src 属性，currentSrc 为空）
    vi.useFakeTimers();
    try {
      const returnedCard = document.createElement("article");
      returnedCard.dataset.vtPost = "grace-test";
      const returnedWrap = document.createElement("div");
      returnedWrap.dataset.imgShimmer = "loading";
      const returnedImg = document.createElement("img");
      returnedImg.setAttribute("src", fallback640);
      Object.defineProperty(returnedImg, "complete", { value: false, configurable: true });
      Object.defineProperty(returnedImg, "currentSrc", { value: "", configurable: true });
      returnedWrap.appendChild(returnedImg);
      returnedCard.appendChild(returnedWrap);
      document.body.appendChild(returnedCard);

      syncImagesInRoot(returnedCard);
      expect(returnedWrap.dataset.imgShimmer).toBe("loading");
      expect(returnedWrap.dataset.imgGrace).toBe("true");
      expect(returnedImg.loading).toBe("eager");

      // 超过 80ms 宽限期仍未完成加载：清除 grace 标记，恢复正常扫光占位
      vi.advanceTimersByTime(90);
      expect(returnedWrap.dataset.imgGrace).toBeUndefined();
      expect(returnedWrap.dataset.imgShimmer).toBe("loading");
    } finally {
      vi.useRealTimers();
    }
  });
});
