import fs from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import subsetFont from "subset-font";
import { collectPoemCharsFromDir } from "./poem-font-collector";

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
 * 本插件根据实际诗词字符实时裁剪出约几十 KB 的 WOFF2 子集：
 * - 开发模式：通过 dev server 中间件在 `/fonts/ChenYuluoyan.woff2` 动态响应并缓存；
 * - 生产模式：在构建结束时写入 `dist/fonts/ChenYuluoyan.woff2`。
 */
export function createFontSubsetPlugin(options: FontSubsetOptions) {
  const fileName = options.outputFileName ?? "ChenYuluoyan.woff2";
  const publicUrl = `/fonts/${fileName}`;
  let cachedBuffer: Buffer | null = null;
  let cachedChars = "";
  let outDir = "dist";

  async function buildSubsetBuffer(): Promise<Buffer> {
    const chars = await collectPoemCharsFromDir(options.contentDir);
    if (cachedBuffer && chars === cachedChars) {
      return cachedBuffer;
    }

    const fontBuffer = await fs.readFile(options.srcFont);
    const subset = await subsetFont(fontBuffer, chars, {
      targetFormat: "woff2",
    });

    cachedBuffer = Buffer.from(subset);
    cachedChars = chars;
    return cachedBuffer;
  }

  return {
    name: "vite-plugin-poem-font-subset",
    configResolved(config: { build: { outDir?: string } }) {
      outDir = config.build.outDir || "dist";
    },
    configureServer(server: MinimalViteServer) {
      server.middlewares.use(publicUrl, async (_req, res, next) => {
        try {
          const buf = await buildSubsetBuffer();
          res.setHeader("Content-Type", "font/woff2");
          res.setHeader("Cache-Control", "no-cache");
          res.end(buf);
        } catch (error) {
          next(error);
        }
      });
    },
    async closeBundle() {
      const destDir = path.resolve(process.cwd(), "dist/fonts");
      const targetOut = path.resolve(process.cwd(), outDir);
      if (!targetOut.includes("dist")) return;

      const buf = await buildSubsetBuffer();
      await fs.mkdir(destDir, { recursive: true });
      await fs.writeFile(path.join(destDir, fileName), buf);
    },
  };
}
