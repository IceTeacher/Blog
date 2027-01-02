import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import { AdmonitionComponent } from "@modules/markdown-nodes/admonition/render/component";
import { GithubCardComponent } from "@modules/markdown-nodes/github-card/render/component";
import { PoemCardComponent, splitPoemLines } from "@modules/markdown-nodes/poem-card/render/component";
import {
  collectPoemCharsFromDir,
  extractPoemCharsFromMarkdown,
} from "@modules/markdown-nodes/poem-card/render/font-collector";
import { optimizeRawHtmlImages, rehypeImageOptimize } from "@plugins/rehype/image-optimize";
import {
  buildResponsiveImageAttrs,
  POST_COVER_SIZES,
  POST_COVER_WIDTHS,
  PROSE_IMAGE_SIZES,
  supportsTencentCiResize,
} from "@utils/media/image-cdn";
import { formatAspectRatio, getMediaDimensions } from "@utils/media/dimensions";
import { describe, expect, it } from "vitest";

function mockImageLookup(src: string) {
  if (src.includes("landscape")) return { width: 1600, height: 900 };
  if (src.includes("portrait")) return { width: 1200, height: 1600 };
  return undefined;
}

describe("诗词字体字符收集与自定义 Rehype 插件", () => {
  it("应确定性提取 :::poem 指令中的标题、作者与诗句字符", () => {
    const sample = `
普通正文不进入诗词子集

:::poem{title="临江仙" author="宇文"}
细雨微风初霁日
水木清华满园春
:::
`;
    const chars = extractPoemCharsFromMarkdown(sample);
    expect(chars.has("临")).toBe(true);
    expect(chars.has("宇")).toBe(true);
    expect(chars.has("霁")).toBe(true);
    expect(chars.has("普")).toBe(false);
  });

  it("应能递归扫描目录去重收集诗词字符集，且可正常解析项目博文目录", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "poem-collector-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, "with-poem.md"),
        `普通正文\n\n:::poem{title="早春" author="宇文"}\n红梅初绽\n红梅再绽\n:::\n`,
        "utf8",
      );
      fs.writeFileSync(path.join(tmpDir, "plain.md"), "仅普通正文，不包含诗词指令", "utf8");

      const fixtureChars = await collectPoemCharsFromDir(tmpDir);
      expect(fixtureChars).toContain("早");
      expect(fixtureChars).toContain("宇");
      expect(fixtureChars).toContain("绽");
      expect(fixtureChars).not.toContain("普");
      expect(new Set(fixtureChars).size).toBe(fixtureChars.length);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    const repoChars = await collectPoemCharsFromDir(path.resolve("src/content/posts"));
    expect(new Set(repoChars).size).toBe(repoChars.length);
  });

  it("PoemCardComponent 应输出语义化 .poem-card 结构", () => {
    expect(splitPoemLines("第一句\n\n  第二句  ")).toEqual(["第一句", "第二句"]);
    const el = PoemCardComponent({ title: "早春", author: "宇文" }, [{ type: "text", value: "红梅初绽\n春意渐长" }]);
    expect(el.tagName).toBe("div");
    expect(el.properties?.className).toContain("poem-card");
  });

  it("AdmonitionComponent 应输出对应类型的提示块", () => {
    const el = AdmonitionComponent({}, [{ type: "text", value: "提示内容" }], "tip");
    expect(el.tagName).toBe("blockquote");
    expect(el.properties?.className).toEqual(["admonition", "bdm-tip"]);
  });

  it("GithubCardComponent 应输出无内联 <script> 的 <github-repo-card> 群岛节点与中文加载提示", () => {
    const el = GithubCardComponent({ repo: "IceTeacher/GazeKeep" }, []);
    const serialized = JSON.stringify(el);
    expect(el.tagName).toBe("github-repo-card");
    expect(el.properties?.dataRepo).toBe("IceTeacher/GazeKeep");
    expect(serialized).not.toContain('"tagName":"script"');
    expect(serialized).toContain("正在获取项目信息…");
    expect(serialized).not.toContain("Loading repository metadata");
  });

  it("rehypeImageOptimize 应同时优化 Markdown 图片与原生 HTML <img> 并注入加载扫光标记", async () => {
    const processor = await createMarkdownProcessor({
      rehypePlugins: [[rehypeImageOptimize, { lookup: mockImageLookup }]],
    });

    const md = [
      "![风景](https://cdn.example.com/landscape.webp)",
      "",
      '<div><img src="https://cdn.example.com/portrait.webp" width="50%" /></div>',
      "",
      '<div><img src="https://cdn.example.com/landscape.webp" style="width: 100%; aspect-ratio: 4/3;" /></div>',
      "",
      '<div><img src="https://cdn.example.com/landscape.webp" loading="eager" decoding="sync" /></div>',
    ].join("\n");

    const { code } = await processor.render(md);

    // Markdown 图片应注入 lazy + async + data-img-state + 像素宽高
    expect(code).toContain(
      '<img src="https://cdn.example.com/landscape.webp" alt="风景" loading="lazy" decoding="async" data-img-state="loading" width="1600" height="900">',
    );
    // width="50%" 原生 HTML 图保留百分比宽度、追加 aspect-ratio 与 loading 状态
    expect(code).toMatch(
      /portrait\.webp"[^>]*width="50%"[^>]*loading="lazy"[^>]*decoding="async"[^>]*data-img-state="loading"[^>]*style="aspect-ratio: 1200 \/ 1600;"/,
    );
    // 已有 aspect-ratio 的图仅补齐 lazy/async/loading 态，不覆盖已有尺寸约束
    expect(code).toMatch(
      /style="width: 100%; aspect-ratio: 4\/3;"[^>]*loading="lazy"[^>]*decoding="async"[^>]*data-img-state="loading"/,
    );
    expect(code).not.toMatch(/aspect-ratio: 4\/3;[^>]*width="1600"/);
    // 显式 eager/sync 不被覆盖
    expect(code).toMatch(/loading="eager" decoding="sync"[^>]*data-img-state="loading"[^>]*width="1600" height="900"/);
  });

  it("optimizeRawHtmlImages 与离线媒体尺寸清单应满足结构契约并可确定性查表", () => {
    const manifestPath = path.resolve("src/assets/media-dimensions.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<
      string,
      { width: number; height: number }
    >;
    const entries = Object.entries(manifest);
    expect(entries.length).toBeGreaterThan(0);

    for (const [mediaUrl, dims] of entries) {
      expect(mediaUrl.length).toBeGreaterThan(0);
      expect(Number.isInteger(dims.width) && dims.width > 0).toBe(true);
      expect(Number.isInteger(dims.height) && dims.height > 0).toBe(true);
    }

    const [sampleUrl, sampleDims] = entries[0]!;
    const dims = getMediaDimensions(sampleUrl);
    expect(dims).toEqual(sampleDims);
    expect(formatAspectRatio(dims)).toBe(`${sampleDims.width} / ${sampleDims.height}`);

    const rewritten = optimizeRawHtmlImages(
      '<img src="https://example.com/a.webp" style="width: 100%; display: block;" width="50%">',
      () => ({ width: 800, height: 600 }),
    );
    expect(rewritten).toContain("aspect-ratio: 800 / 600;");
    expect(rewritten).toContain('loading="lazy"');
    expect(rewritten).toContain('decoding="async"');
    expect(rewritten).toContain('data-img-state="loading"');
  });

  it("buildResponsiveImageAttrs 应为腾讯云 COS 栅格图生成免费基础处理 srcset，并跳过非白名单域名与 SVG/GIF", () => {
    const cosImg = "https://resource.rainafter.cn/img/20261005130841184.webp";
    expect(supportsTencentCiResize(cosImg)).toBe(true);
    expect(supportsTencentCiResize("https://resource.rainafter.cn/img/icon.svg")).toBe(false);
    expect(supportsTencentCiResize("https://resource.rainafter.cn/img/anim.gif")).toBe(false);
    expect(supportsTencentCiResize("https://example.com/photo.webp")).toBe(false);
    expect(supportsTencentCiResize(`${cosImg}?imageMogr2/thumbnail/320x`)).toBe(false);

    const attrs = buildResponsiveImageAttrs(cosImg, {
      widths: [320, 640],
      sizes: "(max-width: 767px) calc(100vw - 2rem), 280px",
      naturalWidth: 4096,
    });
    expect(attrs.fullSrc).toBe(cosImg);
    expect(attrs.src).toBe(`${cosImg}?imageMogr2/thumbnail/640x>/format/webp/quality/78/strip`);
    expect(attrs.srcset).toBe(
      `${cosImg}?imageMogr2/thumbnail/320x>/format/webp/quality/78/strip 320w, ${cosImg}?imageMogr2/thumbnail/640x>/format/webp/quality/78/strip 640w`,
    );
    expect(attrs.sizes).toBe("(max-width: 767px) calc(100vw - 2rem), 280px");

    // 较小的原图（520px）不应请求大于原图宽度的 640w 档位
    const smallAttrs = buildResponsiveImageAttrs("https://resource.rainafter.cn/img/small.webp", {
      widths: [320, 640],
      sizes: "280px",
      naturalWidth: 520,
    });
    expect(smallAttrs.srcset).toContain("320w");
    expect(smallAttrs.srcset).toContain("520w");
    expect(smallAttrs.srcset).not.toContain("640w");

    // 第三方外链原样透传
    expect(buildResponsiveImageAttrs("https://example.com/photo.webp", { widths: [320, 640], sizes: "280px" })).toEqual(
      { src: "https://example.com/photo.webp" },
    );

    // 桌面端封面与正文图 sizes 对齐 800px 实测容器封顶宽度，避免 1x 桌面端跳过 800w 档位
    expect(POST_COVER_WIDTHS).toContain(800);
    expect(POST_COVER_WIDTHS).toContain(1280);
    expect(POST_COVER_SIZES).toContain("800px");
    expect(PROSE_IMAGE_SIZES).toContain("800px");
  });

  it("rehypeImageOptimize 应为腾讯云 COS 图片同步注入 data-full-width/height 供灯箱还原真实原图尺寸", async () => {
    const processor = await createMarkdownProcessor({
      rehypePlugins: [
        [
          rehypeImageOptimize,
          {
            lookup: (src: string) =>
              src.includes("landscape")
                ? { width: 4096, height: 3072 }
                : src.includes("portrait")
                  ? { width: 3072, height: 4096 }
                  : undefined,
          },
        ],
      ],
    });

    const md = [
      "![横图](https://resource.rainafter.cn/img/landscape.webp)",
      "",
      '<div><img src="https://resource.rainafter.cn/img/portrait.webp" style="width: 100%; aspect-ratio: 3/4;" /></div>',
    ].join("\n");

    const { code } = await processor.render(md);

    expect(code).toContain('data-full-src="https://resource.rainafter.cn/img/landscape.webp"');
    expect(code).toContain('data-full-width="4096"');
    expect(code).toContain('data-full-height="3072"');
    // 原生 HTML 图自带 style="aspect-ratio: 3/4;" 时虽跳过 width/height，仍须输出 data-full-width/height
    expect(code).toContain('data-full-src="https://resource.rainafter.cn/img/portrait.webp"');
    expect(code).toContain('data-full-width="3072"');
    expect(code).toContain('data-full-height="4096"');
  });
});
