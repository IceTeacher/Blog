# 雨后初晴社博客 Feature Map（用户视角验证地图）

> 仅维护页面入口、前置条件与可观察终态；内部组件与脚本实现请直接阅读 `src/`。

## 1. 基线前置与环境 doctor

- **全量静态 + 单元 + 浏览器组件门禁**：`pnpm run check:all`
- **生产构建与全文索引**：`pnpm run build`
- **端到端回归（Playwright 跨内核）**：`pnpm run test:e2e`（本地 Chromium + Firefox）或 `pnpm run test:e2e:docker`（BrowserBox 容器内 Chromium + Firefox + WebKit 三内核 6 项目，支持 `--profile windows|macos|linux`）
- **隔离预览启动**（避免占用默认 `4321` 端口）：`pnpm run build && pnpm exec astro preview --host 127.0.0.1 --port 4327`
- **线上部署冒烟**：`pnpm run check:deploy -- --url https://www.rainafter.cn/`
- **不可自动化边界**：真实生产环境 EdgeOne 边缘节点地域缓存命中与第三方评论数据库写入需上线后冒烟核验。

## 2. 通用驱动约定

- **内核与视口矩阵**：
  - L1 自动门禁：桌面 `1440×900` + 移动 `390×844`（含 `360×800` 窄屏断言）；本地默认覆盖 Chromium + Firefox，Ubuntu CI 覆盖 Chromium + Firefox + WebKit 三内核；
  - L2/L3 按需抽检：WebKit 离线复测可走 Playwright Ubuntu 容器；涉及 macOS Safari Metal/字体、Windows 微软雅黑/传统滚动条或 Headless 不支持的 `backdrop-filter` 实机核验时，再按需手动抽检本地虚拟机；
- **主题矩阵**：亮色 + 暗色 + OKLCH 色相切换持久化；
- **终态轮询**：等待 ClientRouter 换页完成、图片加载或搜索面板状态就绪后再截图/断言，禁用死等；
- **零报错红线**：全程要求 `console.error == 0`、`pageerror == 0`。

## 3. 页面到达路径与可观察终态

| 页面 / 旅程        | 用户到达路径                                   | 稳定选择器 / 语义特征                          | 可观察终态断言                                                              |
| :----------------- | :--------------------------------------------- | :--------------------------------------------- | :-------------------------------------------------------------------------- |
| 首页与分页         | 打开 `/` → 点击底部分页                        | `#main-content article`、分页链接              | 首屏文章数等于 `getExpectedPageCount(1)`，侧栏固钉无遮挡与横向溢出          |
| 主题与色相切换     | 点击顶栏主题按钮与色相滑块 → 刷新或跨页        | `<theme-toggle>`、`<hue-picker>`、`data-theme` | 刷新与 ClientRouter 换页后亮暗态与 `--hue` 保持一致、无闪烁                 |
| 归档筛选           | 进入 `/archive/` → 点击分类或标签              | `<archive-filter>`、`?tag=` / `?category=`     | URL 查询参数与展示条目严格一致，切换流畅无残留节点                          |
| 站内搜索           | 点击搜索触发器输入关键词                       | `<site-search>`、`[data-search-results]`       | 命中时展示可点击结果，无命中时返回明确空态且零 Worker 报错                  |
| 文章详情与跨页过渡 | 首页点击任一文章封面/标题进入 `/posts/<slug>/` | `<table-of-contents>`、代码块复制按钮、评论区  | 封面过渡平滑、TOC 滚动高亮准确、代码复制反馈有效、滚动至视口才懒加载 Twikoo |
| 友链与关于页       | 进入 `/friends/` 与 `/about/`                  | 友链卡片与本站互换信息区块                     | 友链数量与 `src/config/friends.ts` 同源一致，无破图或越界排版               |
