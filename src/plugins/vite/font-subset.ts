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
 * - 生产模式：先将子集写入构建缓存，再由 Vite 在计算 CSS 指纹前解析字体资源。
 *   字形变化会同时更新字体及其引用者的 URL，兼容路径单独保留给部署探测。
 */
export function createFontSubsetPlugin(options: FontSubsetOptions) {
  const fileName = options.outputFileName ?? "ChenYuluoyan.woff2";
  const publicUrl = `/fonts/${fileName}`;
  let cachedBuffer: Buffer | null = null;
  let cachedChars = "";
  let isBuild = false;
  let root = process.cwd();
  let subsetPath = "";
  let generated: Promise<Buffer> | undefined;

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
    enforce: "pre" as const,
    configResolved(config: { command: string; cacheDir: string; root: string }) {
      root = config.root;
      isBuild = config.command === "build";
      subsetPath = path.resolve(config.cacheDir, "poem", fileName);
    },
    async buildStart() {
      if (!isBuild) return;
      // Astro 的多个构建环境共用这一轮生成结果，避免重复读取字体并执行子集化。
      generated ??= (async () => {
        const buf = await buildSubsetBuffer();
        await fs.mkdir(path.dirname(subsetPath), { recursive: true });
        await fs.writeFile(subsetPath, buf);
        return buf;
      })();
      await generated;
    },
    transform(code: string, id: string) {
      if (!isBuild || !id.split("?")[0]?.endsWith(".css") || !code.includes(publicUrl)) return;
      const fontUrl = "/" + path.relative(root, subsetPath).split(path.sep).join("/");
      return code.replaceAll(publicUrl, fontUrl);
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
    async writeBundle({ dir }: { dir?: string }) {
      if (!dir || !generated) return;
      const dest = path.join(dir, "fonts", fileName);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, await generated);
    },
  };
}
