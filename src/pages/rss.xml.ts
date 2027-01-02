import rss from "@astrojs/rss";
import { siteConfig } from "@config/site/metadata";
import { getSortedPosts } from "@utils/content/posts";
import { getPostUrlBySlug } from "@utils/url/links";
import type { APIContext } from "astro";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

const parser = new MarkdownIt();

function stripInvalidXmlChars(input: string): string {
  // 过滤 XML 1.0 非法控制字符，避免 RSS 阅读器解析报错
  let result = "";
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    const isValid =
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff);
    if (isValid) result += ch;
  }
  return result;
}

export async function GET(context: APIContext) {
  const posts = await getSortedPosts();

  return rss({
    title: siteConfig.title,
    description: siteConfig.subtitle || "No description",
    site: context.site ?? "https://www.rainafter.cn/",
    items: posts.map(({ entry, slug }) => {
      const cleaned = stripInvalidXmlChars(entry.body ?? "");
      return {
        title: entry.data.title,
        pubDate: entry.data.published,
        description: entry.data.description || "",
        link: getPostUrlBySlug(slug),
        content: sanitizeHtml(parser.render(cleaned), {
          allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
        }),
      };
    }),
    customData: `<language>${siteConfig.lang.replace("_", "-")}</language>`,
  });
}
