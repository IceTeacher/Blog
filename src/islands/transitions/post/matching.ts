/** 列表卡片和详情页共享的角色标识。 */
export const POST_VT_ROLE_NAMES = {
  cover: "post-cover-hero",
  title: "post-title-hero",
  meta: "post-meta-hero",
} as const;

export type PostVtRole = keyof typeof POST_VT_ROLE_NAMES;

/** 按文章标识定位对应的卡片或详情容器。 */
export function findPostContainerBySlug(root: ParentNode, slug: string, excludeDetail: boolean): HTMLElement | null {
  const containers = root.querySelectorAll<HTMLElement>("[data-vt-post]");
  for (const container of containers) {
    if (container.dataset.vtPost !== slug) continue;
    if (excludeDetail && container.id === "post-container") continue;
    if (!excludeDetail && container.id !== "post-container") continue;
    return container;
  }
  return null;
}

/** 在已配对的容器内定位参与过渡的元素。 */
export function findRoleElement(container: Element, role: PostVtRole): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-vt-role="${role}"]`);
}

/** 仅在列表与对应详情之间建立跨文档配对。 */
export function matchPostContainers(
  currentDoc: Document,
  incomingDoc: Document,
): { slug: string; sourceContainer: HTMLElement; targetContainer: HTMLElement } | null {
  const incomingDetail = incomingDoc.querySelector<HTMLElement>("#post-container[data-vt-post]");
  if (incomingDetail?.dataset.vtPost) {
    const slug = incomingDetail.dataset.vtPost;
    const sourceCard = findPostContainerBySlug(currentDoc, slug, true);
    if (sourceCard) {
      return { slug, sourceContainer: sourceCard, targetContainer: incomingDetail };
    }
  }

  const currentDetail = currentDoc.querySelector<HTMLElement>("#post-container[data-vt-post]");
  if (currentDetail?.dataset.vtPost) {
    const slug = currentDetail.dataset.vtPost;
    const targetCard = findPostContainerBySlug(incomingDoc, slug, true);
    if (targetCard) {
      return { slug, sourceContainer: currentDetail, targetContainer: targetCard };
    }
  }

  return null;
}
