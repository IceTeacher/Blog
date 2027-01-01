/**
 * 自定义 Markdown 节点客户端按需水合分发器
 *
 * Why: 纯静态节点（`admonition`、`poem-card`）保持 0 B 客户端 JS；
 * 仅当活文档中真实存在交互型自定义元素时，按需动态 `import()` 对应独立 chunk，
 * 避免普通纯图文文章携带任何节点运行时代码。
 */
export function hydrateMarkdownNodes(root: ParentNode = document): void {
  if (typeof customElements === "undefined") return;

  if (root.querySelector("github-repo-card") && !customElements.get("github-repo-card")) {
    void import("./github-card/runtime/element");
  }

  if (root.querySelector("media-video") && !customElements.get("media-video")) {
    void import("./media/runtime/video-element");
  }
}
