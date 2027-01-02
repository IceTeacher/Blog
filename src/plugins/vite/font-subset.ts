import crypto from "node:crypto";
import fs from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import subsetFont from "subset-font";
import { collectPoemCharsFromDir } from "../../modules/markdown-nodes/poem-card/render/font-collector";

export interface FontSubsetOptions {
  /** 源 TTF 字体路径（放在 src/assets/fonts 下，避免 9MB 原字体被直接拷入 dist/） */
  srcFont: string;
  /** Markdown 内容目录 */
  contentDir: string;
  /** 对外公开的字体文件名 */
  outputFileName?: string;
}

interface MinimalViteServer {
  middlewares: {
    use: (
      route: string,
      handler: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void | Promise<void>,
    ) => void;
  };
}

/**
 * 确定性诗词字体子集化 Vite 插件（基于 subset-font / HarfBuzz WASM）
 *
 * Why: 原 9.1MB ChenYuluoyan.ttf 与 4.6MB 全量 woff2 放在 public/ 下会被整包复制进 dist/。
 * 本插件根据实际诗词字符实时裁剪出最小 WOFF2 子集：
 * - 开发模式：通过 dev server 中间件在 `/fonts/ChenYuluoyan.woff2` 动态响应并缓存；
 * - 生产模式：同时写入 `dist/fonts/ChenYuluoyan.woff2`（兼容部署冒烟探测）与指纹路径
 *   `dist/_astro/ChenYuluoyan.<hash>.woff2`（享 `/_astro/*` 1 年 `immutable` 强缓存），
 *   并在构建后的 `poem-card*.css` 中自动改写指向指纹路径，彻底消除短缓存回源惩罚。
 */
export function createFontSubsetPlugin(options: FontSubsetOptions) {
  const fileName = options.outputFileName ?? "ChenYuluoyan.woff2";
  const baseName = fileName.replace(/\.woff2$/i, "");
  const publicUrl = `/fonts/${fileName}`;
  let cachedBuffer: Buffer | null = null;
  let cachedHash = "";
  let cachedChars = "";
  let outDir = "dist";

  async function buildSubsetBuffer(): Promise<{ buf: Buffer; hash: string }> {
    const chars = await collectPoemCharsFromDir(options.contentDir);
    if (cachedBuffer && chars === cachedChars) {
      return { buf: cachedBuffer, hash: cachedHash };
    }

    const fontBuffer = await fs.readFile(options.srcFont);
    const subset = await subsetFont(fontBuffer, chars, {
      targetFormat: "woff2",
    });

    cachedBuffer = Buffer.from(subset);
    cachedHash = crypto.createHash("sha256").update(cachedBuffer).digest("hex").slice(0, 8);
    cachedChars = chars;
    return { buf: cachedBuffer, hash: cachedHash };
  }

  return {
    name: "vite-plugin-poem-font-subset",
    configResolved(config: { build: { outDir?: string } }) {
      outDir = config.build.outDir || "dist";
    },
    configureServer(server: MinimalViteServer) {
      server.middlewares.use(publicUrl, async (_req, res, next) => {
        try {
          const { buf } = await buildSubsetBuffer();
          res.setHeader("Content-Type", "font/woff2");
          res.setHeader("Cache-Control", "no-cache");
          res.end(buf);
        } catch (error) {
          next(error);
        }
      });
    },
    async closeBundle() {
      const targetOut = path.resolve(process.cwd(), outDir);
      if (!targetOut.includes("dist")) return;

      const destDir = path.resolve(process.cwd(), "dist/fonts");
      const astroDir = path.resolve(process.cwd(), "dist/_astro");
      const { buf, hash } = await buildSubsetBuffer();
      const hashedName = `${baseName}.${hash}.woff2`;
      const hashedUrl = `/_astro/${hashedName}`;

      await fs.mkdir(destDir, { recursive: true });
      await fs.mkdir(astroDir, { recursive: true });
      await Promise.all([
        fs.writeFile(path.join(destDir, fileName), buf),
        fs.writeFile(path.join(astroDir, hashedName), buf),
      ]);

      // 将构建产物 CSS 中的 /fonts/ChenYuluoyan.woff2 指向指纹化 /_astro/ 强缓存路径
      const astroEntries = await fs.readdir(astroDir);
      await Promise.all(
        astroEntries
          .filter((entry) => entry.endsWith(".css"))
          .map(async (entry) => {
            const cssPath = path.join(astroDir, entry);
            const raw = await fs.readFile(cssPath, "utf8");
            if (raw.includes(publicUrl)) {
              await fs.writeFile(cssPath, raw.replaceAll(publicUrl, hashedUrl), "utf8");
            }
          }),
      );
    },
  };
}
