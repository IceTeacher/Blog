/// <reference types="astro/client" />
/// <reference types="unplugin-icons/types/astro" />

interface ImportMetaEnv {
  readonly PUBLIC_TWIKOO_VERSION?: string;
  readonly PUBLIC_TWIKOO_SCRIPT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "subset-font" {
  export default function subsetFont(
    buffer: Buffer,
    text: string,
    options?: { targetFormat?: "woff2" | "woff" | "sfnt" | "truetype" },
  ): Promise<Buffer>;
}

interface Window {
  pagefind?: {
    search: (query: string) => Promise<{
      results: Array<{
        data: () => Promise<{
          url: string;
          meta: { title: string };
          excerpt: string;
        }>;
      }>;
    }>;
    options: (opts: { excerptLength?: number }) => Promise<void>;
  };
}
