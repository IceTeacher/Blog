# AGENTS.md — 雨后初晴社博客工程全局统筹规范

> 本文档是本仓库的最高工程约束文档，面向人类开发者与协作 Agent。任何新增功能、样式调整、结构优化或依赖升级均须遵守以下红线与验收门禁。

## 1. 项目愿景与核心目标

本项目是「雨后初晴社」（`https://www.rainafter.cn/`）的官方站点仓库，核心工程目标如下：

1. **极致 SSG 性能与最小运行时 JS**：全站静态预渲染（SSG），不引入重型前端 SPA 框架运行时；非当前页面所需的 CSS/JS（如 KaTeX、PhotoSwipe、Pagefind、Twikoo）严格按需加载。
2. **高一致性视觉与流畅过渡体验**：主页（文章列表、分页、侧边栏）、归档模块（时间轴、分类/标签筛选）、文章详情页（排版、代码块、公式、诗词卡片、GitHub 卡片、许可证、TOC 目录、上下篇导航）及关于/友链页统一遵循 OKLCH 动态色相与亮暗双模态设计语言。
3. **人类优先的可维护性**：清晰分层、单一职责、高内聚低耦合；禁止为“省事”编写巨型单文件或全局状态面条代码。
4. **完全解耦的评论系统**：Twikoo 独立封装在 `src/modules/comments/twikoo/`，仅通过 `{ path: string }` 与业务页面通信，支持通过构建环境变量 `PUBLIC_TWIKOO_VERSION` 无提交升级前端版本。
5. **配置与视图分离**：站点参数、导航预设、个人资料与友链列表统一收敛于 `src/config/`，严禁将业务数据硬编码在模板组件中。

## 2. 技术栈红线

- **框架与构建**：Astro 7（Rust 编译器 + Vite 8 / Rolldown + Content Layer API `src/content.config.ts`）。
- **类型系统**：TypeScript 7（原生 `tsc --noEmit --runExternalCode` 搭配 `@astrojs/ts-content-mapper` 直接对 `.ts` 与 `.astro` 进行类型检查）。所有 `scripts/*.ts` 均须保持 Node.js 原生可执行的擦除式 TS 语法。
- **样式**：Tailwind CSS v4（`@tailwindcss/vite`）+ 原生 CSS `@layer` / CSS Custom Properties（OKLCH 色彩令牌）。严禁引入 CSS 预处理器或非官方规范类名（由 `pnpm run check:tailwind` 强制拦截）。
- **路由与过渡**：Astro 官方 `<ClientRouter />` + `src/islands/runtime/router/bridge.ts` 原地壳层换页协调器。所有客户端交互脚本必须幂等且正确接入生命周期与 `disconnectedCallback` 清理，防止重复绑定与内存泄漏。
- **交互群岛**：优先纯 Astro 静态直出 + 轻量原生 Web Components（Custom Elements）+ 动态 `import()` 懒加载。禁止为简单交互引入整套前端框架运行时。
- **图标**：构建期零 JS 内联 SVG（`unplugin-icons` + `@iconify-json/*`），严禁客户端运行时加载图标库。
- **代码风格与提交门禁**：
  - `oxlint` 静态检查 + `oxfmt` 格式化（`printWidth: 120`，启用 `"astro": true` 与原生 `sortTailwindcss` 类名排序）；
  - `husky` + `lint-staged` + `commitlint` 提交门禁，提交标题须遵循 `type(scope): emoji 中文描述` 规范（详见 `commitlint.config.ts` 与 `.agents/skills/commit-message*`）。
- **测试体系**：`vitest`（Node 单元测试）+ `@vitest/browser-playwright`（真实 Chromium 组件交互测试）+ Playwright（全链路 E2E 验收）。

## 3. 代码结构与人类可维护性红线

1. **单文件行数红线：≤ 500 行**
   - 仓库内任意源码文件（`src/**`、`scripts/**`、`tests/**`）不得超过 **500 行**。
   - 若文件接近 400 行，必须主动按职责拆分为子组件、纯函数工具或独立样式层。
   - 通过 `pnpm run check:lines` 自动化校验该红线。
2. **三处复用必抽离原则（Rule of Three）**
   - 任何逻辑、类型定义、格式化函数、DOM 查询封装或样式原语，只要在 **≥ 3 处**出现，必须抽离至 `src/utils/`、`src/config/` 或 `src/styles/components/primitives.css`，并在调用处复用。
3. **注释规范（中文 + Why 优先）**
   - 所有公共工具函数、插件、配置对象与模块入口必须附带简洁中文 JSDoc。
   - 对于非显而易见的工程决策（例如为何原地保留壳层 DOM、为何区分页面尾斜杠与评论 `path`、为何在 `<head>` 内联防闪烁主题脚本、为何用 `data-theme` 驱动代码块），必须编写 **Why 注释**说明原因与约束，禁止写复述代码的废话注释。
4. **严格 URL 与评论路径契约（SEO 红线）**
   - `trailingSlash: "always"` 不可更改。
   - 文章路由固定为 `/posts/<slug>/`，保持存量博文 slug 稳定不变。
   - Twikoo 评论 `path` 固定：文章页为 `/posts/<slug>`（无末尾斜杠），友链页为 `/friends`，确保与线上评论数据库索引键严格一致。
   - 归档筛选链接支持 `/archive/?tag=...`、`/archive/?category=...`、`/archive/?uncategorized=true`。

## 4. 模块边界与目录职责

| 目录                                     | 职责边界                                                                                                                                       | 禁止事项                                        |
| :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------- |
| `src/config/`                            | 站点与分页（`site.ts`）、布局（`layout.ts`）、主题（`theme.ts`）、导航预设（`nav.ts`）、友链与互换信息（`friends.ts`）及配置类型（`types.ts`） | 禁止写 DOM 操作或运行时副作用                   |
| `src/content/` & `src/content.config.ts` | Markdown 博文与 `spec` 集合 Schema 定义                                                                                                        | 禁止混入页面或 UI 组件                          |
| `src/assets/`                            | 构建期静态媒体与清单资产（`images/`、`fonts/`、`media-dimensions.json`）                                                                       | 禁止存放无需构建管线处理的公开静态文件          |
| `src/styles/`                            | CSS 分层（`tokens`/`base`/`components`/`prose`/`image-shimmer`/`transitions`/`code-fonts`）                                                    | 禁止写 Twikoo 或自定义节点私有样式              |
| `src/layouts/`                           | `BaseLayout.astro`、`MainGridLayout.astro` 页面骨架                                                                                            | 禁止堆积业务脚本与第三方库初始化                |
| `src/components/`                        | 纯静态 Astro UI 组件（按 `layout/post/archive/sidebar/friends/ui` 分域）                                                                       | 禁止直接操作全局 `window` 状态                  |
| `src/islands/`                           | 原生 Web Components 客户端群岛与路由过渡协调器                                                                                                 | 必须遵循按需加载与 `disconnectedCallback` 清理  |
| `src/modules/analytics/`                 | 完全解耦的站点统计子系统（配置校验 + `runtime/` 共享空闲调度与跨切页持久化 + `providers/` Umami 与 Web Vitals）                                | 禁止侵入 `BaseLayout.astro` 写内联统计代码      |
| `src/modules/comments/`                  | 完全解耦的评论子系统（通用契约 + `twikoo/` 模板/配置/`runtime/`/`styles/` 适配器）                                                             | 禁止反向依赖 `astro:content` 或文章实体类型     |
| `src/modules/markdown-nodes/`            | 独立自定义 Markdown 渲染节点模块（`admonition`/`github-card`/`poem-card`/`media`，各节点按 `render`/`runtime`/`styles` 分层）                  | 禁止在正文手写无尺寸约束的裸 HTML 图片/视频网格 |
| `src/plugins/`                           | Remark / Rehype / Expressive Code / 诗词字体子集化 Astro & Vite 插件                                                                           | 必须是确定性构建，禁止依赖执行顺序巧合          |
| `src/utils/`                             | 内容、媒体、URL 纯函数与独立的浏览器工具                                                                                                       | 禁止耦合具体页面组件                            |
| `scripts/`                               | Node 原生可执行的 TypeScript 门禁与研发辅助脚本                                                                                                | 禁止使用不可擦除的私有 TS 运行时语法            |

## 5. 测试与验收门禁流程

每次功能完成或提交前，必须确保以下门禁全部通过：

1. **静态检查、格式、行数与 Tailwind 规范门禁**：
   ```bash
   pnpm run lint            # oxlint 静态检查
   pnpm run format:check    # oxfmt 格式与 Tailwind 类名排序校验（120 行宽）
   pnpm run typecheck       # astro sync + tsc --noEmit --runExternalCode
   pnpm run check:lines     # 单文件 <= 500 行检查
   pnpm run check:tailwind  # Tailwind CSS v4 官方规范类名检查
   pnpm run check:test-hygiene # 禁止测试硬编码易变站点配置与内容快照
   ```
2. **单元测试（Vitest Node）**：
   ```bash
   pnpm run test:unit
   ```
   覆盖 URL/域名解析、日期格式化、文章归档分组、诗词字体字符收集、自定义 Remark-Rehype 插件、Twikoo 环境变量解析与安全校验等核心纯逻辑。
3. **浏览器组件测试（Vitest Browser Mode - Chromium）**：
   ```bash
   pnpm run test:browser
   ```
   在真实 Chromium 中验证 Web Components（`<theme-toggle>`、`<hue-picker>`、`<site-search>`、`<archive-filter>`、`<widget-collapse>`、`<table-of-contents>`、`<twikoo-comments>`）的 DOM 行为、ARIA 状态、主题切换、Umami 空闲调度与 Pagefind Worker RPC 及事件清理。
4. **E2E 等价构建与端到端测试（本地与 CI 100% 同构）**：
   ```bash
   pnpm run build:e2e       # 以确定性 E2E 虚构统计变量构建 dist/ + Pagefind 并自检产物
   pnpm run test:e2e        # 先校验 dist/ 与 E2E 环境一致，再在真实只读网络 + 写隔离 Fixture 下运行 Playwright
   ```
   在桌面端（`1440×900`）与移动端（`390×844`）双视口下验证首页分页、明暗主题与色相持久化、归档按分类/标签筛选、文章页 TOC 滚动高亮与代码复制、站内搜索、友链展示、评论区视口懒加载、站点统计跨切页存活及 ClientRouter 过渡。
5. **推送前一键 CI 拟真总闸**（由 `.husky/pre-push` 自动执行）：
   ```bash
   pnpm run verify:ci       # check:all + build:e2e + test:e2e + verify:edgeone + git diff --check
   ```
6. **测试与配置/内容解耦及真实网络边界规范**（由 `pnpm run check:test-hygiene` 强制拦截）：
   - 严禁在单元测试或 E2E 测试中硬编码易变业务配置与内容快照（如友链总数、已发布文章数、分页条数、站点标题/统计 ID 字面量、特定老文章在首页的倒序下标或单篇配图数）。
   - 所有 `tests/e2e/*.spec.ts` 必须从 `tests/helpers/e2e-fixture.ts` 导入 `test`/`expect`（默认放行真实只读媒体还原用户环境，精准拦截 `*.e2e.invalid` 与外部写请求），并禁止盲用 `waitUntil: "networkidle"`。
   - 配置测试须检验结构 Schema、合法性与唯一性契约；页面与配置/内容的一致性校验统一通过 `tests/helpers/site-data.ts` 与 `tests/helpers/e2e-navigation.ts` 同源派生或按语义特征动态定位。
   - 用户视角页面到达路径与视觉验收地图见 [docs/FEATURE_MAP.md](docs/FEATURE_MAP.md)。

## 6. 常用命令速查

- `pnpm dev`：启动本地开发服务
- `pnpm build`：生产构建（Astro SSG + 诗词字体子集化 + Pagefind 搜索索引）
- `pnpm run build:e2e`：以与 CI 同构的确定性 E2E 统计变量构建 `dist/` 并自检产物
- `pnpm run test:e2e`：在 `ghcr.io/rainafter-labs/browserbox(-full)` 容器内运行三内核（Chromium/Firefox/WebKit）6 项目 E2E，支持 `--profile windows|macos|linux`
- `pnpm run test:browser:docker`：在 BrowserBox 容器内运行 Vitest Browser 组件测试
- `pnpm preview`：本地预览生产构建产物
- `pnpm run verify:edgeone`：校验 `dist/` 核心产物与 `edgeone.json` 缓存头契约（兼容本地 `.env.local`）
- `pnpm run package:edgeone`：隔离环境变量将 `dist/` 打包为 `.edgeone/` 并校验 `routes.json` 与缓存头契约
- `pnpm run check:deploy -- --url https://www.rainafter.cn/`：执行线上部署冒烟验收
- `pnpm run check:all`：一键执行 `lint` + `format:check` + `typecheck` + `check:lines` + `check:tailwind` + `check:test-hygiene` + `test:unit` + `test:browser`
- `pnpm run verify:ci`：推送前本地一键拟真 CI 全量门禁（含 `check:all`、`build:e2e`、`test:e2e`、`verify:edgeone`、`git diff --check`）
- `pnpm run verify:commits`：使用 `commitlint` 校验提交信息格式
- `pnpm run new-post <filename>`：创建带标准 Frontmatter 的新文章草稿
- `pnpm run sync:media-dims`：增量探测并同步外链图片与视频原始像素尺寸清单
