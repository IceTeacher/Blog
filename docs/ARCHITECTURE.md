# 雨后初晴社 — 系统架构设计文档

> 本文档阐述博客的系统分层、构建期渲染管线、样式级联架构、客户端群岛与视图过渡协调机制、Twikoo 评论解耦设计、SEO 策略及性能预算。

---

## 1. 系统总览与设计原则

```mermaid
flowchart TD
    Content["src/content/ (Markdown + Frontmatter)"] --> Pipeline["Astro 7 Content Layer + Remark/Rehype"]
    Assets["src/assets/ (头图 / 头像 / 诗词背景 / 字体源 / 图片尺寸清单)"] --> Pages["Astro SSG 页面层"]
    Config["src/config/ (site / navigation / appearance / content)"] --> Pages
    Pipeline --> FontSubset["确定性诗词字体子集化 (Vite Plugin)"]
    Pipeline --> Pages
    Pages --> Dist["dist/ 静态 HTML + 分层 CSS + 按需群岛 JS"]
    Dist --> Pagefind["Pagefind 静态全文索引 (dist/pagefind/)"]
    Dist --> Browser["浏览器运行时 (ClientRouter + 原生 Web Components)"]
    Browser --> Twikoo["独立 Twikoo 评论适配器 (视口懒加载)"]
```

核心设计哲学：

- **构建期做重活，运行时做减法**：文章排序、上下篇关联、字数/阅读时长统计、归档年份分组、外链图片宽高比注入、诗词字体子集化、SVG 图标内联与 Pagefind 索引全部在构建期完成。
- **HTML First + 渐进增强**：即使浏览器禁用 JavaScript，主页、归档时间轴、文章全文、关于页与友链页仍可完整阅读，且可被搜索引擎 100% 收录。
- **单向依赖与显式边界**：页面组装布局与组件；纯静态组件不操作全局路由状态；评论子系统与博客内容实体完全解耦。

---

## 2. 内容层与配置中心设计

### 2.1 Content Collections (`src/content.config.ts`)

基于 Astro 7 标准 `glob()` Loader 定义两个内容集合：

- `posts`：`src/content/posts/**/*.md`
  - **稳定 Slug 生成**：基于 `github-slugger` 规则将文件名归一化为稳定 `entry.id`（小写化、保留中文字符、空格转连字符），确保所有文章路由 `/posts/<slug>/` 与线上评论索引路径 `/posts/<slug>` 长期稳定。
  - **按需样式与节点注入**：构建期通过 `src/modules/markdown-nodes/detect.ts` 单趟扫描正文特征，经 `MarkdownNodeStyles.astro` 在 `<head>` 按需注入 `katex.min.css`、`src/styles/typography/code-fonts.css` 及各自定义节点私有样式，零无用渲染阻塞 CSS。
- `spec`：`src/content/spec/about.md`（独立页面 Markdown 内容源）。

### 2.2 统一配置中心 (`src/config/`) 与媒体清单 (`src/assets/`)

- `site/` 维护站点元信息、备案、个人资料和自适应图标。
- `navigation/` 维护导航预设、导航顺序、友链列表及本站互换信息。
- `appearance/` 维护布局尺寸和计算、主题模式与色相、头图及署名。
- `content/` 维护分页与目录、文章授权、代码高亮主题。
- 类型与对应配置就近维护。通过 `@config/<分组>/<模块>` 直接导入，首屏路由只允许引用布局与主题，避免带入导航、翻译和站点数据。
- `src/plugins/astro/public-images.ts` 在开发和静态构建中提供固定图片地址。分享图 `/images/banner.jpg` 与旧邮件 `/images/emails/fuwari/banner.jpg` 共用一份源图。诗词卡片使用带指纹的 AVIF/WebP，站外旧链接 `/poem-card/{light,dark}.jpg` 由 EdgeOne 以 301 跳转到同名 WebP。
- `src/assets/media-dimensions.json`：由 `pnpm run sync:media-dims` 离线增量生成的远程图片与视频原始像素宽高表，供构建期 O(1) 查询并注入 `width` / `height` 与 `aspect-ratio`，彻底消除媒体加载导致的布局偏移（CLS）。

---

## 3. 样式与设计令牌架构（Tailwind CSS v4 + 原生 CSS 级联层）

全站样式统一建立在标准 CSS `@layer` 级联层之上，明确隔离框架基础层、组件层、正文排版层与第三方评论覆盖层：

```css
@layer theme, base, components, utilities, prose, comments;
```

1. **`src/styles/foundation/tokens.css`**：
   - 基于 OKLCH 色彩空间定义全站语义令牌（`--hue`、`--primary`、`--page-bg`、`--card-bg`、`--btn-*`、`--toc-*`、`--admonitions-color-*` 等）及亮/暗双模态映射（`:root` 与 `:root.dark`）。
   - 在 `src/styles/global.css` 中通过 `@custom-variant dark (&:where(.dark, .dark *));` 与 `@theme` 注册显式深色变体与字体栈。
2. **`src/styles/foundation/base.css`**：全局文本选区高亮、标准 CSS 细滚动条样式与无闪烁基础排版。
3. **`src/styles/components/primitives.css`**：封装 `.card-base`、`.btn-plain`、`.btn-regular`、`.btn-card`、`.expand-animation`、`.float-panel`、`.dash-line`、`.text-90/75/50/30/25`、`.meta-icon` 等高频视觉原语。
4. **`src/styles/typography/prose.css` + `src/modules/markdown-nodes/*/styles/index.css`**：
   - `prose.css` 仅在含 Markdown 正文的页面引入，各自定义节点私有样式由 `MarkdownNodeStyles.astro` 按需注入。
5. **`src/styles/components/image-shimmer.css` + `src/styles/motion/transitions.css`**：图片加载微光骨架屏、`<ClientRouter />` 共享元素视图过渡、`onload-animation` 错峰入场及 `prefers-reduced-motion` 无障碍降级。
6. **规范类名门禁**：通过 `scripts/check-tailwind-canonical.ts` 直接调用 Tailwind v4 官方 `canonicalizeCandidates` API，确保全仓始终使用标准 v4 工具类写法，并配合 `oxfmt` 的 `sortTailwindcss` 自动保持类名顺序一致。

---

## 4. 路由过渡与原地壳层协调（`<ClientRouter />`）

`src/islands/runtime/router/bridge.ts` 作为幂等单例协调器，统一接管客户端导航与滚动驱动状态：

1. **同壳层原地换页（In-Place Shell Swap）**：
   - 在 `MainGridLayout` 页面之间切换时，实时保留顶部导航栏、Banner 横幅、左侧个人资料栏与主栅格 DOM 实例，仅原子替换 `#content-wrapper` 与 `#toc`；
   - 彻底避免顶栏重挂载触发的入场动画闪烁与头图重复解码，并让首页（`65vh`）与内页（`35vh`）Banner 通过 GPU 合成层平滑伸缩。
2. **文章共享元素视图过渡（`src/islands/transitions/post/controller.ts` + `src/islands/transitions/animations/controller.ts`）**：
   - 在列表卡片与文章详情页之间按 `slug` 动态配对 `cover`、`title`、`meta` 共享元素；
   - 桌面端通过离屏 Canvas 零回流测宽判断标题折行数一致性，移动端自动退化为单封面主视觉飞行，配合 WAAPI 同步驱动壳层视差与兄弟卡片错峰退让。
3. **主题防闪烁与浮层清理**：
   - `astro:before-swap` 阶段提前向 `newDocument` 同步 `html.dark` 与 `--hue`；
   - `astro:after-swap` 自动收起浮动面板并瞬时复位滚动驱动的导航栏、TOC 与返回顶部按钮状态。

---

## 5. 客户端群岛与运行时性能预算

全站遵循 **“首屏零框架运行时 + 交互按需激活”** 原则：

| 群岛 / 模块        | 实现载体                                   | 加载时机                                                         | 预估体积 (gzip)           |
| :----------------- | :----------------------------------------- | :--------------------------------------------------------------- | :------------------------ |
| 主题防闪烁引导     | `<head>` 内联同步脚本                      | 首次 HTML 绘制前                                                 | ~0.4 KB                   |
| 路由与视图过渡协调 | `src/islands/runtime/router/bridge.ts`     | ClientRouter 生命周期                                            | ~3.5 KB                   |
| 亮暗模式切换       | `<theme-toggle>` Custom Element            | 随顶栏模块加载                                                   | ~0.7 KB                   |
| 主题色相调节       | `<hue-picker>` Custom Element              | 随顶栏模块加载                                                   | ~0.6 KB                   |
| 侧边栏折叠展开     | `<widget-collapse>` Custom Element         | 存在折叠项时激活                                                 | ~0.3 KB                   |
| 归档筛选增强       | `<archive-filter>` Custom Element          | 仅 `/archive/` 页加载                                            | ~0.8 KB                   |
| 站内全文搜索       | `<site-search>` Custom Element             | 首次聚焦/点击时直连 `pagefind-worker.js`（Dedicated Web Worker） | 首屏 0 KB（主线程零引擎） |
| 站点统计           | `src/modules/analytics/`                   | Umami 在 `window.load` 后空闲异步激活 + 主线程 Web Vitals 桥接   | 首屏 0 ms 争抢            |
| 文章目录高亮       | `<table-of-contents>` Custom Element       | 仅文章详情页加载                                                 | ~1.2 KB                   |
| 图片灯箱           | `src/islands/media/lightbox/controller.ts` | 含图文章页首次点击图片时动态 `import('photoswipe/lightbox')`     | 首屏 0 KB（按需加载）     |
| GitHub 卡片        | `<github-repo-card>` Custom Element        | 含卡片文章页经共享单例 IO 进入视口时按需拉取并缓存               | ~0.8 KB                   |
| 展示型视频         | `<media-video>` Custom Element             | 仅 `::video{preset="showcase"}` 按需激活视口播停控制             | ~0.5 KB                   |
| Twikoo 评论        | `<twikoo-comments>` Custom Element         | 含评论页距离视口 `300px` 时懒加载远程脚本                        | 按需加载                  |

---

## 6. 独立子系统：Twikoo 评论与站点统计

### 6.1 Twikoo 评论子系统与环境变量化升级

```text
src/modules/comments/
├── types.ts                 # 供应商无关通用评论契约：CommentMountProps { path: string; class?: string }
├── CommentSection.astro     # 统一入口壳组件（不耦合文章集合类型）
└── twikoo/
    ├── TwikooWidget.astro   # 挂载容器 + 按需引入 ./styles/index.css?url 与 ./runtime/element
    ├── config.ts            # TwikooProviderConfig + PUBLIC_TWIKOO_VERSION / PUBLIC_TWIKOO_SCRIPT_URL 解析校验
    ├── runtime/
    │   ├── loader.ts        # 单例脚本加载器（幂等防重复注入、错误重试、ClientRouter 切页样式自愈）
    │   └── element.ts       # <twikoo-comments> 视口懒加载 Web Component（含卸载清理）
    └── styles/
        ├── index.css        # 按需加载聚合入口（0 首屏渲染阻塞）
        ├── theme.css        # 令牌定义、输入表单、按钮阶梯、排序与分页适配层
        ├── comments.css     # 评论卡片、圆形头像、管理员操作栏、无边框标签与楼中楼样式层
        └── panels.css       # OwO 表情面板、评论代码块与管理面板深色覆层样式层
```

### EdgeOne Pages 无提交升级机制

`src/modules/comments/twikoo/config.ts` 在构建期读取 `PUBLIC_TWIKOO_VERSION`（未设置时回退内置稳定版本 `2.0.20`）及可选镜像变量 `PUBLIC_TWIKOO_SCRIPT_URL`，并执行严格的字符白名单校验。线上升级 Twikoo 前端时，只需在 GitHub `production` Variables 更新环境变量并手动触发一次 `CI & Deploy`，即可在不产生任何代码提交的前提下完成升级。

### 6.2 站点统计子系统与轻量化空闲调度

```text
src/modules/analytics/
├── types.ts                     # 统计配置、加载策略与序列化载荷契约
├── config.ts                    # PUBLIC_* 环境变量白名单校验、可选默认值回退与本地回环主机门控
├── AnalyticsHead.astro          # BaseLayout <head> 唯一挂载入口（配置载体带 transition-persist）
├── runtime/
│   ├── client.ts                # 客户端协调入口（读取配置载荷、本地回环门控、启动 Umami 与 Web Vitals）
│   └── script-lifecycle.ts      # 共享原语：Post-Load/空闲/VT 避让调度 + 防重执行注入 + ClientRouter 跨切页持久化守护
└── providers/
    ├── umami.ts                 # SDK 空闲加载，按 Astro 完成导航的顺序回放页面浏览快照
    ├── page.ts                  # 页面 URL 与同源来源归一化，忽略页内锚点
    └── umami-web-vitals.ts      # 主线程被动 PerformanceObserver 采集（astro:before-swap 精准结算旧页指标）
```

- **轻量化 Umami 空闲注入 + 跨切页持久存活**：在 `window.load` 后空闲期经共享 `script-lifecycle.ts` 异步注入官方脚本（首屏 0 ms 阻塞、零代理请求），通过单一 `astro:before-swap` 守护处理器向 `newDocument.head` 同步持久化占位 `<meta>` 并标记 `data-astro-exec=""`，确保同壳层与跨壳层（`/404/`）切页时脚本恒为 1 份且零重复执行；同时由 `providers/umami-web-vitals.ts` 在标题改写前精确结算旧页 `{ url, title, referrer }` 及完整 `ttfb / fcp / lcp / cls / inp`。

---

## 7. 构建期专项工程能力

1. **确定性诗词字体子集化（`src/plugins/vite/font-subset.ts`）**：
   - 原始字体存放于 `src/assets/fonts/ChenYuluoyan.ttf`，避免数 MB 完整字体进入公开目录；
   - 构建期确定性扫描 `src/content/posts/**/*.md` 中全部 `:::poem` 指令的标题、作者与正文字符，通过 `subset-font` 生成 WOFF2 子集。生产构建在 Vite 计算样式指纹前解析字体依赖，字形变化时字体和 CSS 同步更新。`dist/fonts/` 保留部署探测用的兼容副本。
2. **全套 SEO 与结构化数据**：
   - 全站标准 `<link rel="canonical">`（严格遵循 `trailingSlash: "always"`）；
   - 完整 OpenGraph 与 Twitter Cards 元数据；
   - 首页输出 `WebSite` JSON-LD，文章页输出 `BlogPosting` + `BreadcrumbList` JSON-LD；
   - 自动生成 `rss.xml` 与 `sitemap-index.xml`。
3. **多层自动化测试与类型门禁**：
   - **TypeScript 7 全量检查**：通过 `@astrojs/ts-content-mapper` 让 Go 原生 `tsc` 同时覆盖 `src/`、`scripts/`、`tests/` 与全部 `.astro` 模板；
   - **Vitest 双工程**：`unit` 工程验证纯逻辑与插件输出，`browser` 工程在真实 Chromium 中验证所有自定义元素的 DOM 交互与生命周期清理；
   - **Playwright E2E**：针对真实生产构建产物（`dist/` + `pagefind`）执行桌面与移动端全链路回归测试。
