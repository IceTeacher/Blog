/// <reference types="astro/client" />
/// <reference types="unplugin-icons/types/astro" />

interface ImportMetaEnv {
  readonly PUBLIC_TWIKOO_VERSION?: string;
  readonly PUBLIC_TWIKOO_SCRIPT_URL?: string;
  readonly PUBLIC_ANALYTICS_ENABLE?: string;
  readonly PUBLIC_CLARITY_ID?: string;
  readonly PUBLIC_UMAMI_SCRIPT_URL?: string;
  readonly PUBLIC_UMAMI_WEBSITE_ID?: string;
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
    options?: (opts: { excerptLength?: number }) => Promise<void>;
    preload?: (query: string) => Promise<void>;
  };
  clarity?: ((...args: unknown[]) => void) & {
    q?: unknown[];
    v?: string;
    t?: boolean;
  };
  umami?: {
    track: (...args: unknown[]) => Promise<void> | void;
    identify: (...args: unknown[]) => Promise<void> | void;
  };
  rainafterEnableLocalAnalytics?: boolean;
}
