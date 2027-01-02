# 雨后初晴社 (RainAfter Blog)

> 雨中，听雨声轻灵。雨后，赏水木清华。聆听这广阔天地，感受那动人瞬间。

**雨后初晴社**（[`https://www.rainafter.cn/`](https://www.rainafter.cn/)）个人博客源码仓库，基于 **Astro 7**、**TypeScript 7** 与 **Tailwind CSS v4** 构建，专注于纯静态预渲染（SSG）性能、细腻的共享元素视图过渡体验与高可维护性的模块化工程架构。

## 核心特性

- **纯静态预渲染与按需加载**：全站静态直出 HTML，首屏零前端 SPA 框架运行时；KaTeX 数学公式样式、PhotoSwipe 图片灯箱、Pagefind 全文检索与 Twikoo 评论组件均按需懒加载。
- **OKLCH 动态主题系统**：基于原生 CSS Custom Properties 与 OKLCH 色彩空间，支持亮色 / 暗色 / 跟随系统三态无闪烁切换，以及 `0–360°` 主题色相实时调节与持久化。
- **原地壳层换页与共享元素过渡**：基于 Astro `<ClientRouter />` 与自定义视图过渡编排器，在列表页与文章详情页之间实现封面、标题、元数据的平滑飞行过渡及顶栏 / 横幅零重挂载衔接。
- **特色内容扩展**：
  - `:::poem` 古风诗词卡片，搭配构建期自动扫描字符并按需子集化的辰宇落雁体 WOFF2 字体；
  - `::github{repo="owner/repo"}` 仓库信息卡片（固定两行简介高度防偏移，进入视口按需拉取并缓存）；
  - `:::gallery` 与 `::video` 统一媒体指令（支持单图说明、多图/多视频响应式网格、`player`/`showcase` 视频模式与视口节能播控）；
  - Expressive Code 代码高亮、折叠区块、行号与一键复制；
  - 离线外链媒体尺寸清单（`src/assets/media-dimensions.json`），构建期零远程请求锁定图片与视频真实宽高比，彻底消除布局偏移（CLS）。
- **解耦的评论与统计子系统**：Twikoo 评论独立封装于 `src/modules/comments/twikoo/`（支持 `PUBLIC_TWIKOO_VERSION` 无提交升级，样式按需加载）；Umami 统计独立封装于 `src/modules/analytics/`，通过共享 `runtime/script-lifecycle.ts` 实现 `window.load` 空闲异步激活、视图过渡避让与 ClientRouter 跨切页持久化，并配主线程被动 Web Vitals 桥接器。
- **站内搜索纯 Worker 直连**：`<site-search>` 直连 `/pagefind/pagefind-worker.js` JSON RPC 协议，消除主线程 47.2 KB `pagefind.js` 重复下载与解析开销。

## 技术栈

| 领域           | 选型                                                                           |
| :------------- | :----------------------------------------------------------------------------- |
| 框架与构建     | Astro 7（Rust 编译器 + Content Layer API）+ Vite 8                             |
| 类型系统       | TypeScript 7（原生 `tsc --runExternalCode` + `@astrojs/ts-content-mapper`）    |
| 样式体系       | Tailwind CSS v4（`@tailwindcss/vite`）+ 原生 CSS `@layer` 级联层               |
| 客户端交互     | 原生 Web Components（Custom Elements）+ View Transitions API                   |
| 站内搜索       | Pagefind 静态全文索引                                                          |
| 代码质量与门禁 | `oxlint` + `oxfmt`（120 行宽 + Tailwind 类名自动排序）+ `husky` + `commitlint` |
| 测试体系       | Vitest 5（Node 单元测试 + Playwright Chromium 浏览器组件测试）+ Playwright E2E |

## 目录结构

```text
.
├── docs/
│   └── ARCHITECTURE.md          # 系统架构与渲染管线设计文档
├── public/                      # 独立公开资源（友链横幅、Favicon、站点验证文件）
├── scripts/                     # 原生 TypeScript 工程与门禁脚本
│   ├── check-line-count.ts      # 单文件 ≤ 500 行门禁校验
│   ├── check-tailwind-canonical.ts # Tailwind CSS v4 规范类名门禁与自动修复
│   ├── check-test-hygiene.ts    # 测试与易变配置解耦及 E2E Fixture 隔离门禁
│   ├── e2e-env.ts               # 本地与 CI 共享的 E2E 确定性统计环境与产物一致性格检
│   ├── run-e2e.ts               # 同构 E2E 构建与测试入口（build:e2e / test:e2e）
│   ├── new-post.ts              # 新建文章草稿脚手架
│   ├── serve-dist.ts            # 本地预览与 E2E 共用的静态服务器，兼容旧图重定向
│   └── sync-media-dimensions.ts # 外链图片与视频原始像素宽高增量同步工具
├── src/
│   ├── assets/                  # 构建期处理的静态资产（头像、诗词字体源、图片尺寸清单）
│   ├── components/              # 纯静态 Astro UI 组件（按 layout/post/archive/sidebar/friends/ui 分域）
│   ├── config/                  # 按 site、navigation、appearance、content 分组，类型随配置维护
│   ├── content/                 # Markdown 博文（posts/）与独立页面内容（spec/）
│   ├── i18n/                    # 多语言文案字典
│   ├── islands/                 # 原生 Web Components 客户端交互群岛与路由过渡协调器
│   ├── layouts/                 # 页面骨架（BaseLayout / MainGridLayout）
│   ├── modules/
│   │   ├── analytics/           # 独立解耦的站点统计子系统（runtime/ 共享生命周期 + providers/ Umami 与 Web Vitals）
│   │   ├── comments/            # 独立解耦的评论子系统（通用契约 + twikoo/ 配置/runtime/styles 适配器）
│   │   └── markdown-nodes/      # 独立自定义渲染节点模块（admonition / github-card / poem-card / media）
│   ├── pages/                   # Astro 文件路由与 RSS 订阅源
│   ├── plugins/                 # Remark / Rehype / Expressive Code / 诗词字体子集化插件
│   ├── styles/                  # 原生 CSS 级联层（tokens / base / components / prose / transitions 等）
│   └── utils/                   # 纯函数工具层（内容聚合、归档筛选、URL、日期、主题存储、DOM）
└── tests/                       # 单元测试（unit/）、浏览器组件测试（browser/）与端到端测试（e2e/）
```

## 快速开始

### 环境要求

- **Node.js**：`>= 22.18.0`（推荐 Node.js 24 LTS，支持原生直接执行 `.ts` 脚本）
- **包管理器**：`pnpm`（见 `package.json` 中的 `packageManager` 字段）

### 安装与本地开发

```bash
# 安装依赖（同时自动初始化 Husky Git 钩子）
pnpm install

# 启动本地开发服务器
pnpm dev

# 构建生产静态产物并生成 Pagefind 搜索索引
pnpm build

# 本地预览生产构建产物
pnpm preview
```

### 日常创作命令

```bash
# 在 src/content/posts/ 下创建带标准 Frontmatter 的文章草稿
pnpm run new-post <文章文件名>

# 新增包含外链图片或视频的文章后，增量同步媒体原始宽高清单以防止 CLS
pnpm run sync:media-dims
```

## GitHub Actions 与 EdgeOne Makers 自动部署

本项目通过 [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) 在每次推送到 `main`（或手动触发 `workflow_dispatch`）时自动完成全量门禁校验、静态构建、安全打包与 **腾讯云 EdgeOne Makers** 生产直传：

1. **并行门禁**。`quality` 负责静态检查、单元测试与提交校验。`e2e` 复用一个 BrowserBox 容器，依次运行 Vitest Chromium 组件测试、确定性 E2E 构建及 Playwright 三内核双视口回归。测试与生产构建只共享 Astro 图片缓存，各自生成内容和统计配置。
2. **安全打包与直传**：全部门禁通过后，`deploy-production` 注入生产环境变量执行 `pnpm run build`，经 `pnpm run package:edgeone` 以最小化子进程环境与空 `ENV_STR` 生成 `.edgeone/` 并核对 `routes.json`、缓存头与核心产物，随后调用 `edgeone makers deploy .edgeone -e production`（内置 3 次退避重试）直传上线；
3. **线上冒烟验收**：发布后自动运行 `node scripts/check-deploy.ts --url "$SITE_URL" --require-analytics` 探测核心页面、SEO 端点、Pagefind 索引、Worker 和 WASM、诗词字体、统计配置挂载、指纹资源及 404 路由。

### 首次配置（EdgeOne + GitHub）

1. 在 EdgeOne Makers 控制台创建「直接上传」类型项目并绑定生产域名 `www.rainafter.cn`，随后在「API Token」页面创建令牌；
2. 在 GitHub 仓库（或 `production` Environment）中配置以下必需项：
   - **Secret**：`EDGEONE_API_TOKEN`（EdgeOne API Token）；可选 `EDGEONE_HTTPS_PROXY`（当海外 Runner 访问中国站 API 遭遇 EdgeOne `522` 回源超时时，用于指定国内/近源出口代理）
   - **Variable**：`EDGEONE_PROJECT`（EdgeOne 项目名称）；可选 `DEPLOY_RUNNER`（默认 `ubuntu-24.04`，可指向国内自托管 Runner 以避开跨境 522）
   - **可选 Variable**：`SITE_URL`（默认 `https://www.rainafter.cn/`）以及下方全部 `PUBLIC_*` 构建变量（详见 [`.env.example`](./.env.example)）：

| 变量名                     | 默认值                     | 说明                                                                                                               |
| :------------------------- | :------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_TWIKOO_VERSION`    | `2.0.20`                   | Twikoo 评论系统前端版本号。升级 Twikoo 前端时只需在 GitHub Variables 修改该变量并手动触发一次 `CI & Deploy` 即可。 |
| `PUBLIC_TWIKOO_SCRIPT_URL` | 留空（使用 npmmirror CDN） | 可选自定义 Twikoo 前端脚本完整 URL；配置后优先于 `PUBLIC_TWIKOO_VERSION` 默认 CDN 地址。                           |
| `PUBLIC_ANALYTICS_ENABLE`  | 跟随构建模式（生产开）     | 统计总开关，支持 `true`/`false`/`on`/`off`/`1`/`0`。                                                               |
| `PUBLIC_UMAMI_SCRIPT_URL`  | 留空（不启用）             | Umami 脚本完整 URL（在 GitHub `production` Variables 中配置，白名单校验 `http(s)://` 或根路径 `/`）。              |
| `PUBLIC_UMAMI_WEBSITE_ID`  | 留空（不启用）             | Umami 站点 UUID（在 GitHub `production` Variables 中配置；设为 `false`/`off`/`0` 可关闭）。                        |

> 本地应急部署命令：`pnpm run deploy:edgeone -- -n <项目名> -t "$(cat ~/.config/edgeone-token)"`（令牌文件请置于仓库外并设为 `600` 权限）。

## 质量校验与测试门禁

```bash
pnpm run lint            # oxlint 静态代码检查
pnpm run format          # oxfmt 全仓格式化（120 行宽 + Tailwind 类名排序）
pnpm run format:check    # oxfmt 格式一致性检查
pnpm run typecheck       # astro sync + TypeScript 7 原生类型检查（覆盖 .ts 与 .astro）
pnpm run check:lines     # 校验所有源码文件均 ≤ 500 行
pnpm run check:tailwind  # 校验全仓 Tailwind CSS v4 类名均为官方规范写法
pnpm run check:test-hygiene # 校验测试无易变配置硬编码、E2E 禁用 networkidle 且统一使用共享 Fixture
pnpm run test:unit       # 运行 Vitest Node 单元测试
pnpm run test:browser    # 运行 Vitest Browser Mode（Chromium）组件交互测试
pnpm run build:e2e       # 以与 CI 同构的确定性统计变量构建 E2E 静态站点并自检产物
pnpm run test:e2e        # 通过 Docker 启动 BrowserBox 三内核 Playwright 全链路端到端测试（自动校验 dist 一致性、真实只读网络与写操作隔离）
pnpm run verify:edgeone  # 本地校验 dist 核心产物与 edgeone.json 缓存头契约
pnpm run check:all       # 一键执行全部静态门禁与单元/浏览器测试
pnpm run verify:ci       # 推送前一键执行与 GitHub Actions 同构的全量本地预检（pre-push 默认触发）
```

### 媒体回归与流量核对

常规 E2E 在独立浏览器上下文中运行。公共夹具隔离外部写请求，按 URL 和字节区间缓存公开图床资源。本地 BrowserBox 挂载 `~/.cache/rainafter-blog/e2e-media/v3`，可设置 `E2E_MEDIA_DIR` 指向独立目录。GitHub Actions 按周和内容指纹更新缓存，生产部署不使用这份缓存。

构建 E2E 产物后，可以用同一目录连续运行两次，比较每次输出的图床字节数，再执行直连专项。

```bash
export E2E_MEDIA_DIR="$(mktemp -d)"
pnpm run test:e2e --grep @live-media
pnpm run test:e2e --grep @live-media
E2E_LIVE=1 pnpm run test:e2e --workers=1 --grep @live-media
unset E2E_MEDIA_DIR
```

直连专项绕过媒体缓存，桌面与移动 Chromium 依次验证图片解码、视频播放进度和目录定位。文章内容、媒体模块或尺寸清单发生变化时（含推入 `main` 发布前）、每周定时任务以及手动勾选 `live_media` 时，CI 以单 Worker 追加这一检查，确保新媒体在真实 CDN 上可播放；定时任务和勾选该选项的手动运行均不发布。

本地报告位于 `test-results/summary.md`。Actions 摘要按测试模块和浏览器项目分组，重试通过的用例单列为 Flaky。流量按已记录的响应体统计，包含重试，单列图床与其他外站的来源。取消请求可能只有事件记录，实际计费流量以 EdgeOne 为准。

## 许可协议

- 博客文章内容默认采用 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 许可协议（详见各文章底部版权声明）。
