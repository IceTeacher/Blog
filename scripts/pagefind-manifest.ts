/** 本地打包与线上探测均按 Pagefind 语言清单定位索引和 WASM。 */
export function pagefindFiles(body: string) {
  const parsed = JSON.parse(body) as {
    languages?: Record<string, { hash: string; page_count: number; wasm?: string | null }>;
  };
  const languages = parsed?.languages;
  if (!languages || !Object.keys(languages).length) throw new Error("Pagefind 缺少语言索引");
  return Object.values(languages).map((entry) => {
    if (
      typeof entry?.hash !== "string" ||
      !/^[\w-]+$/.test(entry.hash) ||
      !Number.isSafeInteger(entry.page_count) ||
      entry.page_count <= 0
    )
      throw new Error("Pagefind 索引无效");
    const wasm = entry.wasm ?? "unknown";
    if (typeof wasm !== "string" || !/^[\w-]+$/.test(wasm)) throw new Error("Pagefind WASM 名称无效");
    return { meta: `pagefind/pagefind.${entry.hash}.pf_meta`, wasm: `pagefind/wasm.${wasm}.pagefind` };
  });
}
