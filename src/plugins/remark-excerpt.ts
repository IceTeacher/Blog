import { toString as mdastToString } from "mdast-util-to-string";

interface MdastRoot {
  children: Array<{ type: string }>;
}

interface VFileLike {
  data: {
    astro?: {
      frontmatter?: Record<string, unknown>;
    };
  };
}

/**
 * 提取文章首个正文段落作为默认摘要，注入 frontmatter.excerpt
 */
export function remarkExcerpt() {
  return (tree: MdastRoot, { data }: VFileLike) => {
    let excerpt = "";
    for (const node of tree.children) {
      if (node.type !== "paragraph") continue;
      excerpt = mdastToString(node as Parameters<typeof mdastToString>[0]);
      break;
    }
    if (data.astro?.frontmatter) {
      data.astro.frontmatter.excerpt = excerpt;
    }
  };
}
