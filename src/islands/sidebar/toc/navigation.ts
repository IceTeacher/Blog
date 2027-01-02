const ANCHOR_NAV_FALLBACK_TIMEOUT_MS = 800;

/** 在锚点滚动期间暂停目录自动居中，超时或抵达即解锁。 */
export class AnchorNavigation {
  target: HTMLElement | null = null;
  private timer: number | null = null;
  clear(): void {
    this.target = null;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  select(
    event: Event,
    headingIdxMap: Map<string, number>,
    active: boolean[],
    headings: HTMLElement[],
    update: () => void,
  ) {
    const anchor = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement);
    if (!anchor) return;
    const id = decodeURIComponent(anchor.hash.substring(1));
    const idx = headingIdxMap.get(id);
    this.clear();
    if (idx === undefined) return;
    // Why: 若点击目标所在章节当前已在视口内，IntersectionObserver 不会重复触发 isIntersecting=true，
    // 直接跳过加锁避免目录跟随滚动被永久卡死；未相交时加锁并设超时兜底释放且触发刷新。
    if (active[idx]) return;
    this.target = headings[idx] ?? null;
    if (this.target) {
      this.timer = window.setTimeout(() => {
        this.clear();
        update();
      }, ANCHOR_NAV_FALLBACK_TIMEOUT_MS);
    }
  }
}
