/** 返回列表时让相邻卡片按顺序出现。 */
export function animateExitListReveal(
  activeAnimations: Animation[],
  easing: string,
  adoptedContent: Element,
  targetContainer: HTMLElement,
  durationMs: number,
  activeRoles: string[],
  shellAscending: boolean,
): void {
  const listCards = Array.from(adoptedContent.querySelectorAll<HTMLElement>("article[data-vt-post]"));
  const targetIdx = listCards.indexOf(targetContainer);
  const isMobile = window.innerWidth < 768;

  activeAnimations.push(
    targetContainer.animate([{ opacity: 0.9 }, { opacity: 1 }], {
      duration: Math.round(durationMs * 0.6),
      easing,
    }),
  );

  // 未参与位图共享过渡的标题/元数据（如移动端轴序反转或桌面端折行变化帖）：
  // 等待封面按指数曲线彻底让出文字区（移动端 ~44% / 桌面端 ~46%）后再清晰浮现，杜绝封面踩穿文字。
  const nonSharedHeaderRoles = ["title", "meta"].filter((r) => !activeRoles.includes(r));
  const headerExitDelay = Math.round(durationMs * (isMobile ? 0.44 : 0.46));
  for (const role of nonSharedHeaderRoles) {
    const el = targetContainer.querySelector<HTMLElement>(`[data-vt-role="${role}"]`);
    if (!el) continue;
    activeAnimations.push(
      el.animate(
        [
          { opacity: 0, transform: `translate3d(0, ${isMobile ? 8 : 5}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(135, Math.round(durationMs * 0.52)),
          delay: headerExitDelay,
          easing,
          fill: "backwards",
        },
      ),
    );
  }

  const extraExitDelay = Math.round(durationMs * (nonSharedHeaderRoles.length > 0 ? (isMobile ? 0.46 : 0.4) : 0.24));
  for (const extraEl of targetContainer.querySelectorAll<HTMLElement>("[data-vt-card-extra]")) {
    activeAnimations.push(
      extraEl.animate(
        [
          { opacity: 0, transform: "translate3d(0, 6px, 0)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(135, Math.round(durationMs * 0.54)),
          delay: extraExitDelay,
          easing,
          fill: "backwards",
        },
      ),
    );
  }

  // Why: 目标卡片上方的兄弟卡片不会与下行/右缩的封面碰撞，自首帧即保持 0.62 可见托底、0ms 延迟；
  // 下方兄弟卡片在桌面端高封面回缩上收（shellAscending）时多留 36% 延迟并微下让道，杜绝高封面下沿挂踩下一篇卡片。
  const deferBelowForTallCover = shellAscending && !isMobile && activeRoles.includes("cover");
  for (let i = 0; i < listCards.length; i++) {
    const sibling = listCards[i];
    if (!sibling || sibling === targetContainer) continue;
    const isAbove = targetIdx >= 0 && i < targetIdx;
    const offsetY = isAbove ? -8 : deferBelowForTallCover ? 22 : 10;
    const startOpacity = isAbove ? 0.62 : deferBelowForTallCover ? 0 : 0.32;
    const delay = isAbove ? 0 : deferBelowForTallCover ? Math.round(durationMs * 0.36) : 30;
    activeAnimations.push(
      sibling.animate(
        [
          { opacity: startOpacity, transform: `translate3d(0, ${offsetY}px, 0)` },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        {
          duration: Math.max(150, Math.round(durationMs * 0.6)),
          delay,
          easing,
          fill: "backwards",
        },
      ),
    );
  }
}
