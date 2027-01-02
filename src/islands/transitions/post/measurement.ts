let measureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureCanvasCtx(): CanvasRenderingContext2D | null {
  if (measureCanvasCtx !== undefined) return measureCanvasCtx;
  if (typeof document === "undefined") return null;
  try {
    measureCanvasCtx = document.createElement("canvas").getContext("2d");
  } catch {
    measureCanvasCtx = null;
  }
  return measureCanvasCtx;
}

export function measureElementLineCount(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const parsedLineHeight = Number.parseFloat(style.lineHeight);
  const fontSize = Number.parseFloat(style.fontSize) || 30;
  const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.2;
  if (lineHeight <= 0 || rect.height <= 0) return 1;
  return Math.max(1, Math.round(rect.height / lineHeight));
}

/**
 * 预测标题在目标布局（详情页 36px 全宽 vs 列表页 30px 去封面宽）下是否保持相同折行数
 *
 * Why: 当首页标题折行高于详情页（例如 2 行 72px vs 1 行 44px）时，对文字位图执行宽高插值
 * 必然出现字号缩水/巨字裁切与残影暂留；通过离屏 Canvas 测宽（<0.05ms、零回流）提前拦截。
 */
export function canMorphDesktopTitle(sourceTitleEl: HTMLElement, goingHome: boolean, hasCover: boolean): boolean {
  const sourceLines = measureElementLineCount(sourceTitleEl);
  const text = sourceTitleEl.textContent?.trim() ?? "";
  if (!text) return false;

  const mainContent = document.getElementById("main-content");
  const mainWidth = mainContent?.clientWidth ?? 0;
  const ctx = getMeasureCanvasCtx();
  if (!ctx || mainWidth <= 0) {
    return sourceLines === 1;
  }

  const style = getComputedStyle(sourceTitleEl);
  const fontWeight = style.fontWeight || "700";
  const fontFamily = style.fontFamily || "sans-serif";
  // 列表页 md+：text-3xl (30px)，宽 = mainWidth*(1-0.28)-12-44（有封面）或 mainWidth-52-12-44（无封面）
  // 详情页 md+：text-[2.25rem] (36px)，宽 = mainWidth - 72 (px-9 两侧内边距)
  const targetFontPx = goingHome ? 30 : 36;
  const targetContentWidth = goingHome ? (hasCover ? mainWidth * 0.72 - 56 : mainWidth - 108) : mainWidth - 72;

  if (targetContentWidth <= 120) return false;

  ctx.font = `${fontWeight} ${targetFontPx}px ${fontFamily}`;
  const measuredWidth = ctx.measureText(text).width;
  // 留出 6% 换行安全余量（兼顾中英文断词与字体字距差异）
  const estimatedTargetLines = Math.max(1, Math.ceil(measuredWidth / (targetContentWidth * 0.94)));
  return sourceLines === estimatedTargetLines;
}

/** 仅对视口中实际可见的元素拍摄起始快照。 */
export function isElementVisibleInViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
}
