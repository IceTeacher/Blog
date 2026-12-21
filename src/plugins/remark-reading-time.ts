import { toString as mdastToString } from "mdast-util-to-string";
import getReadingTime from "reading-time";

interface VFileLike {
  data: {
    astro?: {
      frontmatter?: Record<string, unknown>;
    };
  };
}

/**
 * 计算文章字数与预计阅读分钟数，注入 frontmatter.words / frontmatter.minutes
 */
export function remarkReadingTime() {
  return (tree: Parameters<typeof mdastToString>[0], { data }: VFileLike) => {
    const textOnPage = mdastToString(tree);
    const stats = getReadingTime(textOnPage);
    if (data.astro?.frontmatter) {
      data.astro.frontmatter.minutes = Math.max(1, Math.round(stats.minutes));
      data.astro.frontmatter.words = stats.words;
    }
  };
}
