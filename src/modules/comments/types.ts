/**
 * 评论子系统对外契约（完全解耦于博客内容模型与具体评论供应商）
 *
 * Why: 业务页面（文章详情页、友链页或独立留言页）仅通过逻辑路径 `path` 与评论系统通信，
 * 不耦合 `CollectionEntry<"posts">` 或任何供应商私有配置，使评论组件可在任意路由独立挂载与替换。
 */
export interface CommentMountProps {
  /** 评论索引路径（如 `/posts/xxx` 或 `/friends`，需与后端评论记录保持一致） */
  path: string;
  /** 可选容器附加样式类 */
  class?: string;
}
