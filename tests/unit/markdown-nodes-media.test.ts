import fs from "node:fs";
import path from "node:path";
import { createMarkdownProcessor, type RemarkPlugins } from "@astrojs/markdown-remark";
import { detectMarkdownFeatures } from "@modules/markdown-nodes/detect";
import { GalleryComponent } from "@modules/markdown-nodes/media/render/gallery";
import {
  computeResponsiveWidthForHeight,
  ensureDefiniteImageStyle,
  parseAspectRatio,
} from "@modules/markdown-nodes/media/render/sizing";
import { VideoComponent } from "@modules/markdown-nodes/media/render/video";
import { optimizeRawHtmlImages, rehypeImageOptimize } from "@plugins/rehype-image-optimize";
import { parseDirectiveNode } from "@plugins/remark-directive-rehype";
import rehypeComponents from "rehype-components";
import remarkDirective from "remark-directive";
import { describe, expect, it } from "vitest";
import { extractMediaUrls } from "../../scripts/sync-media-dimensions.ts";

function mockMediaLookup(src: string) {
  if (src.includes("demo.mp4") || src.includes("clip.mp4")) return { width: 1920, height: 1080 };
  if (src.includes("phone.png")) return { width: 1080, height: 2400 };
  if (src.includes("mail-a.webp")) return { width: 734, height: 1037 };
  if (src.includes("mail-b.webp")) return { width: 758, height: 1391 };
  if (src.includes("landscape.webp")) return { width: 4096, height: 3072 };
  if (src.includes("diagram.svg")) return { width: 940, height: 658 };
  return undefined;
}

describe("markdown-nodes/media 统一媒体指令与尺寸锁定", () => {
  it("sizing 工具应准确推导 max-height + aspect-ratio 的响应式确定宽度，不破坏已有定高/定宽图", () => {
    expect(parseAspectRatio("16/9")).toEqual({ w: 16, h: 9 });
    expect(parseAspectRatio("9 / 20")).toEqual({ w: 9, h: 20 });
    expect(parseAspectRatio("natural")).toBeNull();
    expect(computeResponsiveWidthForHeight("520px", { w: 9, h: 20 })).toBe("min(calc(520px * 9 / 20), 100%)");

    // 1. 仅 max-height + aspect-ratio：补齐响应式确定宽度，防止 0x0 塌陷
    const maxHeightOnly = ensureDefiniteImageStyle("max-height: 520px; aspect-ratio: 9/20; object-fit: contain;", {
      width: 1080,
      height: 2400,
    });
    expect(maxHeightOnly.style).toContain("width: min(calc(520px * 9 / 20), 100%);");
    expect(maxHeightOnly.shouldInjectHtmlDims).toBe(false);

    // 2. 已有确定 height + aspect-ratio（如 Twikoo 对比图）：原样保留且不注入 HTML width 防止横向拉宽
    const fixedHeight = ensureDefiniteImageStyle("height: 430px; aspect-ratio: 734/1037; object-fit: cover;", {
      width: 734,
      height: 1037,
    });
    expect(fixedHeight.style).toBe("height: 430px; aspect-ratio: 734/1037; object-fit: cover;");
    expect(fixedHeight.shouldInjectHtmlDims).toBe(false);

    // 3. optimizeRawHtmlImages 端到端兜底验证
    const rewritten = optimizeRawHtmlImages(
      '<img src="https://example.com/phone.png" style="max-height: 520px; aspect-ratio: 9/20;" />',
      mockMediaLookup,
    );
    expect(rewritten).toContain("width: min(calc(520px * 9 / 20), 100%);");
    expect(rewritten).not.toContain('width="1080"');
  });

  it("detectMarkdownFeatures 应单趟识别 :::gallery 与 ::video 且忽略代码块示例", () => {
    expect(detectMarkdownFeatures('::video{src="https://a.com/v.mp4"}').hasMedia).toBe(true);
    expect(detectMarkdownFeatures(":::gallery{cols=2}\n![](https://a.com/a.webp)\n:::").hasMedia).toBe(true);
    expect(detectMarkdownFeatures('```md\n::video{src="https://a.com/v.mp4"}\n```').hasMedia).toBe(false);
  });

  it("::video 应区分 player（默认带控制条、0 JS）与 showcase（视口懒播群岛、无盲目 autoplay）并锁定分辨率", async () => {
    const processor = await createMarkdownProcessor({
      remarkPlugins: [remarkDirective, parseDirectiveNode] as unknown as RemarkPlugins,
      rehypePlugins: [
        [
          rehypeComponents,
          {
            components: {
              "md-video": (props: Record<string, string | boolean | undefined>, children: never[]) =>
                VideoComponent(props, children, mockMediaLookup),
            },
          },
        ],
      ],
    });

    const md = [
      '::video{src="https://cdn.example.com/demo.mp4 " caption="实录演示" preset="showcase"}',
      "",
      '::video{src="https://cdn.example.com/clip.mp4" caption="教学回放" poster="https://cdn.example.com/p.webp"}',
    ].join("\n");

    const { code } = await processor.render(md);

    // showcase 模式：清理尾空格、包在 <media-video>、无原生 autoplay、带 loop/muted/playsinline/preload=none 与 1920x1080 锁定
    expect(code).toContain('<media-video data-showcase="true">');
    expect(code).toContain('src="https://cdn.example.com/demo.mp4"');
    expect(code).toContain('width="1920"');
    expect(code).toContain('height="1080"');
    expect(code).toContain("aspect-ratio: 1920 / 1080;");
    expect(code).toContain('preload="none"');
    expect(code).not.toContain("autoplay");
    expect(code).toContain('<figcaption class="md-media-caption">实录演示</figcaption>');

    // player 默认模式：无 <media-video>、带 controls、有 poster 时默认 preload="none"
    expect(code).toContain('src="https://cdn.example.com/clip.mp4"');
    expect(code).toContain('poster="https://cdn.example.com/p.webp"');
    expect(code).toContain('preload="none"');
    expect(code).toContain("controls");
    expect(code).toContain('<figcaption class="md-media-caption">教学回放</figcaption>');
  });

  it(":::gallery 应支持限高竖屏图、定高对比图、整组说明与嵌套 ::video 网格", async () => {
    const processor = await createMarkdownProcessor({
      remarkPlugins: [remarkDirective, parseDirectiveNode] as unknown as RemarkPlugins,
      rehypePlugins: [
        [rehypeImageOptimize, { lookup: mockMediaLookup }],
        [
          rehypeComponents,
          {
            components: {
              "md-video": (props: Record<string, string | boolean | undefined>, children: never[]) =>
                VideoComponent(props, children, mockMediaLookup),
              gallery: (props: Record<string, string | undefined>, children: never[]) =>
                GalleryComponent(props, children, mockMediaLookup),
            },
          },
        ],
      ],
    });

    const md = [
      ':::gallery{cols="auto" min="240px" ratio="9/20" maxHeight="520px" fit="contain"}',
      '![主页](https://example.com/phone.png "主页状态")',
      ":::",
      "",
      ':::gallery{cols="auto" min="300px" height="430px" fit="cover"}',
      '![邮件A](https://resource.rainafter.cn/img/mail-a.webp "邮件A说明")',
      '![邮件B](https://resource.rainafter.cn/img/mail-b.webp "邮件B说明")',
      ":::",
      "",
      ':::gallery{cols="auto" min="320px" ratio="16/9" caption="双视频对比"}',
      '::video{src="https://cdn.example.com/demo.mp4" caption="演示A" preset="showcase"}',
      '::video{src="https://cdn.example.com/clip.mp4" caption="演示B" preset="showcase"}',
      ":::",
    ].join("\n");

    const { code } = await processor.render(md);

    // 1. 限高竖屏截图：确定响应式宽度 + 保留 alt + 将 title 转为 figcaption 并清掉原生 title
    expect(code).toContain(
      "width: min(calc(520px * 9 / 20), 100%); max-height: 520px; aspect-ratio: 9 / 20; object-fit: contain;",
    );
    expect(code).toContain('<figcaption class="md-media-caption">主页状态</figcaption>');
    expect(code).not.toContain('title="主页状态"');

    // 2. 定高对比图：依据清单真实像素比例 734/1037 与 758/1391 自动生成响应式宽度并保留 COS data-full-*
    expect(code).toContain("width: min(calc(430px * 734 / 1037), 100%); aspect-ratio: 734 / 1037; object-fit: cover;");
    expect(code).toContain("width: min(calc(430px * 758 / 1391), 100%); aspect-ratio: 758 / 1391; object-fit: cover;");
    expect(code).toContain('data-full-width="734"');
    expect(code).toContain('data-full-height="1037"');

    // 3. 嵌套视频网格：渲染两条 <media-video> 与组底部总说明
    expect(code).toContain('<figcaption class="md-media-caption md-gallery-caption">双视频对比</figcaption>');
    expect((code.match(/<media-video\b/g) ?? []).length).toBe(2);
  });

  it("全仓博文静态媒体契约：零裸 HTML 媒体、无尾空白 URL 且全部外链媒体已录入 media-dimensions.json", () => {
    const postsDir = path.resolve("src/content/posts");
    const manifest = JSON.parse(fs.readFileSync(path.resolve("src/assets/media-dimensions.json"), "utf8")) as Record<
      string,
      { width: number; height: number }
    >;

    const postFiles = fs
      .readdirSync(postsDir)
      .filter((name) => name.endsWith(".md"))
      .toSorted();
    expect(postFiles.length).toBeGreaterThan(0);

    for (const file of postFiles) {
      const raw = fs.readFileSync(path.join(postsDir, file), "utf8");
      const withoutCode = raw.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, "");

      // 1. 正文不得残留手写裸 HTML <img> / <video>
      const rawMediaTags = withoutCode.match(/<(?:img|video)\b[^>]*>/gi) ?? [];
      expect(rawMediaTags, `${file} 应统一使用 Markdown 图片、:::gallery 或 ::video 替代裸 HTML 媒体`).toEqual([]);

      // 2. ::video 指令的 src/poster 不得含首尾空白
      for (const directiveMatch of withoutCode.matchAll(/^::video\{([^}]*)\}/gm)) {
        const attrs = directiveMatch[1] ?? "";
        for (const attr of attrs.matchAll(/\b(?:src|poster)=["']([^"']*)["']/gi)) {
          const val = attr[1] ?? "";
          expect(val, `${file} 中 ::video 属性 URL 不得含首尾空白`).toBe(val.trim());
        }
      }

      // 3. 文中全部外链图片与视频均已录入离线尺寸清单
      for (const mediaUrl of extractMediaUrls(raw)) {
        const dims = manifest[mediaUrl];
        expect(dims, `${file} 缺少媒体尺寸记录（请运行 pnpm run sync:media-dims）：${mediaUrl}`).toBeDefined();
        expect(dims!.width).toBeGreaterThan(0);
        expect(dims!.height).toBeGreaterThan(0);
      }
    }
  });
});
