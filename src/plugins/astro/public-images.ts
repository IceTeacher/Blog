import { createReadStream } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import type { AstroIntegration } from "astro";
import { publicImageFiles, redirectLegacyImage } from "./image-paths";

/** 已发送邮件和站外分享需要长期可用的地址，不能依赖每次构建生成的指纹。 */
export function publicImages(): AstroIntegration {
  let source: URL;
  return {
    name: "blog-public-images",
    hooks: {
      "astro:config:done": ({ config }) => {
        source = new URL("assets/images/", config.srcDir);
      },
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const pathname = req.url?.split("?", 1)[0];
          if (!pathname) return next();
          if (redirectLegacyImage(pathname, res)) return;
          const file = publicImageFiles.get(pathname);
          if (!file) return next();
          res.setHeader("Content-Type", file.endsWith(".jpg") ? "image/jpeg" : "image/webp");
          createReadStream(new URL(file, source)).on("error", next).pipe(res);
        });
      },
      "astro:build:done": async ({ dir }) => {
        for (const [pathname, file] of publicImageFiles) {
          const output = new URL(pathname.slice(1), dir);
          await mkdir(new URL(".", output), { recursive: true });
          await copyFile(new URL(file, source), output);
        }
      },
    },
  };
}
