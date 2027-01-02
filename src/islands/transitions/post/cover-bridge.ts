/**
 * 封面共享过渡的零拷贝源图桥接底图工具
 *
 * Why:
 * 1. 列表卡片（320w/640w）与详情页封面（480w/800w/1280w）使用不同的数据万象宽度档位；
 *    首次访问文章页或关闭浏览器缓存时，目标高清图在 NEW 快照采集瞬间尚未完成网络下载。
 * 2. 若仅凭源图已解码就隐藏 OLD 快照并提前清除扫光占位，会导致过渡全程及高清图到达前出现纯空白；
 *    而复制 URL 到新建 `<img>` 在关闭浏览器缓存时仍会触发二次网络请求。
 * 3. 在 `performInPlaceShellSwap` 阶段，浏览器已完成 OLD 快照采集，即将丢弃旧主内容区的已解码源图；
 *    直接迁移该活体源图节点（不修改 `src`/`srcset`/`sizes`）作为目标容器底层桥接图，可在零网络请求下
 *    让 NEW 快照同步携带完整未裁切像素，待目标高清图 `load + decode()` 完成后无缝切换并移除桥接节点。
 */

export const COVER_BRIDGE_ATTR = "data-vt-cover-bridge";

/** 获取封面容器内真实目标 `<img>`（排除临时桥接节点） */
export function findPrimaryCoverImage(container: Element): HTMLImageElement | null {
  return container.querySelector<HTMLImageElement>(`img:not([${COVER_BRIDGE_ATTR}])`);
}

function getMediaImage(node: HTMLElement): HTMLImageElement | null {
  return node instanceof HTMLImageElement ? node : node.querySelector<HTMLImageElement>("img");
}

function isDecodedImage(img: HTMLImageElement | null): boolean {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

/**
 * 查找封面容器内当前已解码且可见的活体媒体节点：
 * 优先返回已完成升级的主 `<img>`；若主图仍在高清升级（含已触发 load 但 decode() 尚未完成）
 * 或升级失败隐藏中，则回退复用当前可见的已解码桥接节点，杜绝快速折返时迁入 opacity:0 主图导致空白。
 */
export function findDecodedCoverMedia(container: Element): { img: HTMLImageElement; node: HTMLElement } | null {
  const primary = findPrimaryCoverImage(container);
  if (primary && !primary.dataset.vtCoverUpgrading && !primary.dataset.vtCoverUpgradeError && isDecodedImage(primary)) {
    return { img: primary, node: (primary.closest("picture") as HTMLElement | null) ?? primary };
  }

  const bridge = container.querySelector<HTMLElement>(`[${COVER_BRIDGE_ATTR}="true"]`);
  if (bridge) {
    const bridgeImg = getMediaImage(bridge);
    if (bridgeImg && isDecodedImage(bridgeImg)) {
      return { img: bridgeImg, node: (bridgeImg.closest("picture") as HTMLElement | null) ?? bridgeImg };
    }
  }

  return null;
}

/**
 * 在 OLD 快照采集前短暂等待源封面完成解码（上限 45ms），返回可直接桥接的活体媒体节点
 */
export async function ensureSourceCoverDecoded(
  container: Element,
  signal: AbortSignal,
  budgetMs = 45,
): Promise<HTMLElement | null> {
  const ready = findDecodedCoverMedia(container);
  if (ready) return ready.node;

  const primary = findPrimaryCoverImage(container);
  if (primary && typeof primary.decode === "function") {
    await Promise.race([
      primary.decode().catch(() => {}),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, budgetMs);
      }),
    ]);
    if (signal.aborted) return null;
  }

  return findDecodedCoverMedia(container)?.node ?? null;
}

/**
 * 在目标封面挂载到活文档后同步保障 NEW 快照像素就绪：
 * - 若目标高清图已同步就绪（命中内存缓存），直接清扫占位并返回 `true`；
 * - 否则将已解码源图节点零拷贝迁移至底层桥接，监听目标图 `load + decode()` 后平滑接棒并清理桥接节点；
 * - 若源图与目标图均未就绪，则保留原生扫光占位并返回 `false`。
 */
export function mountCoverBridge(targetCoverEl: HTMLElement, sourceMediaNode: HTMLElement | null): boolean {
  const targetImg = findPrimaryCoverImage(targetCoverEl);
  if (!targetImg) return false;

  if (isDecodedImage(targetImg)) {
    targetCoverEl.dataset.imgShimmer = "loaded";
    delete targetCoverEl.dataset.imgReveal;
    delete targetImg.dataset.vtCoverUpgrading;
    delete targetImg.dataset.vtCoverUpgradeError;
    return true;
  }

  if (!sourceMediaNode) return false;
  const sourceImg = getMediaImage(sourceMediaNode);
  if (!sourceImg || !isDecodedImage(sourceImg)) return false;

  const objectPosition = targetImg.style.objectPosition || sourceImg.style.objectPosition || "center";
  sourceMediaNode.setAttribute(COVER_BRIDGE_ATTR, "true");
  sourceMediaNode.setAttribute("aria-hidden", "true");
  sourceImg.setAttribute(COVER_BRIDGE_ATTR, "true");
  sourceImg.setAttribute("aria-hidden", "true");
  delete sourceImg.dataset.vtCoverUpgrading;
  delete sourceImg.dataset.vtCoverUpgradeError;
  sourceImg.style.objectPosition = objectPosition;

  const targetAnchor = (targetImg.closest("picture") as HTMLElement | null) ?? targetImg;
  targetCoverEl.insertBefore(sourceMediaNode, targetAnchor);

  targetImg.dataset.vtCoverUpgrading = "true";
  delete targetImg.dataset.vtCoverUpgradeError;
  targetCoverEl.dataset.imgShimmer = "loaded";
  delete targetCoverEl.dataset.imgReveal;

  let upgraded = false;
  const finishUpgrade = async () => {
    if (upgraded) return;
    if (typeof targetImg.decode === "function") {
      await targetImg.decode().catch(() => {});
    }
    if (!targetImg.isConnected || targetImg.naturalWidth === 0) return;
    upgraded = true;
    delete targetImg.dataset.vtCoverUpgrading;
    delete targetImg.dataset.vtCoverUpgradeError;
    if (sourceMediaNode.parentElement === targetCoverEl) {
      sourceMediaNode.remove();
    }
  };

  // Why: 必须在任一终态立即互相解绑 load/error 监听；否则仅靠 `{ once: true }` 会在成功后
  // 残留 error 监听闭包，连环切页时持续引用历史源图与容器子树导致内存累积。
  const cleanupListeners = () => {
    targetImg.removeEventListener("load", onLoad);
    targetImg.removeEventListener("error", onError);
  };

  const onLoad = () => {
    cleanupListeners();
    void finishUpgrade();
  };

  const onError = () => {
    cleanupListeners();
    if (upgraded) return;
    delete targetImg.dataset.vtCoverUpgrading;
    // Why: 目标高清图异常失败时保持已解码桥接底图可见并隐藏破损主图，避免退化为裂图图标。
    targetImg.dataset.vtCoverUpgradeError = "true";
  };

  // Why: 刚挂载进活文档的 `<img>` 在 srcset 选源微任务完成前可能短暂呈现 `complete === true && naturalWidth === 0`，
  // 不可据此误判为加载失败；始终通过真实 load/error 事件收口，既覆盖同步命中也允许失败前继续等待。
  targetImg.addEventListener("load", onLoad);
  targetImg.addEventListener("error", onError);

  return true;
}
