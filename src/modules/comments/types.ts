/**
 * 评论子系统对外契约（完全解耦于博客内容模型）
 *
 * Why: 业务页面（文章详情页、友链页或独立留言页）仅通过逻辑路径 `path` 与评论系统通信，
 * 不耦合 `CollectionEntry<"posts">`，使评论组件可在任意路由独立挂载与升级。
 */
export interface CommentMountProps {
  /** 评论索引路径（如 `/posts/xxx` 或 `/friends`，需与后端评论记录保持一致） */
  path: string;
  /** 可选容器附加样式类 */
  class?: string;
}

export interface TwikooProviderConfig {
  /** 是否启用 Twikoo 评论 */
  enable: boolean;
  /** Twikoo 前端版本号（支持通过环境变量 `PUBLIC_TWIKOO_VERSION` 覆盖） */
  version: string;
  /** Twikoo 后端服务地址（envId） */
  envId: string;
  /** 可选自定义脚本地址（自托管或私有镜像时覆盖默认 npmmirror CDN，支持 `PUBLIC_TWIKOO_SCRIPT_URL`） */
  customScriptUrl?: string;
  /** 评论界面语言 */
  lang: string;
  /** 视口懒加载预触发边距 */
  lazyRootMargin: string;
}
