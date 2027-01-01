import path from "node:path";
import { type RemarkPlugins, unified } from "@astrojs/markdown-remark";
import sitemap from "@astrojs/sitemap";
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections";
import { pluginLineNumbers } from "@expressive-code/plugin-line-numbers";
import tailwindcss from "@tailwindcss/vite";
import expressiveCode from "astro-expressive-code";
import { defineConfig } from "astro/config";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeComponents from "rehype-components";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive";
import remarkGithubAdmonitionsToDirectives from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import remarkSectionize from "remark-sectionize";
import Icons from "unplugin-icons/vite";
import { expressiveCodeConfig } from "./src/config/site";
import { pluginCustomCopyButton } from "./src/plugins/expressive-code/custom-copy-button";
import { pluginLanguageBadge } from "./src/plugins/expressive-code/language-badge";
import { AdmonitionComponent } from "./src/plugins/rehype-component-admonition";
import { GithubCardComponent } from "./src/plugins/rehype-component-github-card";
import { PoemCardComponent } from "./src/plugins/rehype-component-poem-card";
import { rehypeImageOptimize } from "./src/plugins/rehype-image-optimize";
import { rehypeTableWrap } from "./src/plugins/rehype-table-wrap";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype";
import { remarkExcerpt } from "./src/plugins/remark-excerpt";
import { remarkReadingTime } from "./src/plugins/remark-reading-time";
import { createFontSubsetPlugin } from "./src/plugins/vite-plugin-font-subset";

const remarkPlugins = [
  remarkMath,
  remarkReadingTime,
  remarkExcerpt,
  remarkGithubAdmonitionsToDirectives,
  remarkDirective,
  remarkSectionize,
  parseDirectiveNode,
] as unknown as RemarkPlugins;

export default defineConfig({
  site: "https://www.rainafter.cn/",
  base: "/",
  trailingSlash: "always",
  // Why: `<ClientRouter />` 已默认调用 `init({ prefetchAll: true })`（默认 hover 策略）；
  // 不再重复声明 `prefetch` 配置，避免 Astro 在全站每页额外注入 47B 的 `page.*.js` 多余 HTTP 请求。
  integrations: [
    expressiveCode({
      themes: [expressiveCodeConfig.theme, expressiveCodeConfig.theme],
      plugins: [pluginCollapsibleSections(), pluginLineNumbers(), pluginLanguageBadge(), pluginCustomCopyButton()],
      defaultProps: {
        wrap: true,
        overridesByLang: {
          shellsession: {
            showLineNumbers: false,
          },
        },
      },
      styleOverrides: {
        codeBackground: "var(--codeblock-bg)",
        borderRadius: "0.75rem",
        borderColor: "none",
        codeFontSize: "0.875rem",
        codeFontFamily:
          "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
        codeLineHeight: "1.5rem",
        frames: {
          editorBackground: "var(--codeblock-bg)",
          terminalBackground: "var(--codeblock-bg)",
          terminalTitlebarBackground: "var(--codeblock-topbar-bg)",
          editorTabBarBackground: "var(--codeblock-topbar-bg)",
          editorActiveTabBackground: "none",
          editorActiveTabIndicatorBottomColor: "var(--primary)",
          editorActiveTabIndicatorTopColor: "none",
          editorTabBarBorderBottomColor: "var(--codeblock-topbar-bg)",
          terminalTitlebarBorderBottomColor: "none",
        },
        textMarkers: {
          delHue: "0",
          insHue: "180",
          markHue: "250",
        },
        lineNumbers: {
          foreground: "#8b949e",
        },
      },
      frames: {
        showCopyToClipboardButton: false,
      },
    }),
    sitemap(),
  ],
  markdown: {
    processor: unified({
      remarkPlugins,
      rehypePlugins: [
        rehypeKatex,
        rehypeSlug,
        rehypeImageOptimize,
        rehypeTableWrap,
        [
          rehypeComponents,
          {
            components: {
              github: GithubCardComponent,
              poem: PoemCardComponent,
              note: (props: Record<string, unknown>, children: never[]) => AdmonitionComponent(props, children, "note"),
              tip: (props: Record<string, unknown>, children: never[]) => AdmonitionComponent(props, children, "tip"),
              important: (props: Record<string, unknown>, children: never[]) =>
                AdmonitionComponent(props, children, "important"),
              caution: (props: Record<string, unknown>, children: never[]) =>
                AdmonitionComponent(props, children, "caution"),
              warning: (props: Record<string, unknown>, children: never[]) =>
                AdmonitionComponent(props, children, "warning"),
            },
          },
        ],
        [
          rehypeAutolinkHeadings,
          {
            behavior: "append",
            properties: {
              className: ["anchor"],
            },
            content: {
              type: "element",
              tagName: "span",
              properties: {
                className: ["anchor-icon"],
                "data-pagefind-ignore": true,
              },
              children: [{ type: "text", value: "#" }],
            },
          },
        ],
      ],
    }),
  },
  vite: {
    plugins: [
      tailwindcss(),
      // Why: unplugin-icons 默认 scale 为 1.2（生成 width/height="1.2em"），
      // 与原项目 astro-icon / @iconify/svelte 的 1em 基准不一致，显式设为 1 以精确还原全站图标尺寸。
      Icons({
        compiler: "astro",
        scale: 1,
      }),
      createFontSubsetPlugin({
        srcFont: path.resolve("./src/assets/fonts/ChenYuluoyan.ttf"),
        contentDir: path.resolve("./src/content/posts"),
      }),
    ],
  },
});
