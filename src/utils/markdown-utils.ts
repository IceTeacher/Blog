/**
 * 构建期 Markdown 文本特征检测工具
 */

export interface MarkdownFeatures {
  hasMath: boolean;
  hasCode: boolean;
  hasPoem: boolean;
  hasGithub: boolean;
  hasAdmonition: boolean;
}

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, "");
}

/**
 * 检测 Markdown 正文是否包含 KaTeX 数学公式语法
 *
 * Why: 用于构建期按需注入 `katex.css`，使不含公式的文章页与列表页免于加载 ~25KB 的公式样式与字体声明。
 */
export function hasMathSyntax(markdown: string | undefined): boolean {
  if (!markdown) return false;
  // 移除围栏代码块与行内代码，避免误判 shell/JS 中的 `$` 变量符号
  const withoutCodeBlocks = stripFencedCodeBlocks(markdown).replace(/`[^`\n]+`/g, "");
  return /\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/.test(withoutCodeBlocks);
}

/**
 * 检测 Markdown 正文是否包含代码块或行内代码（按需加载 JetBrains Mono 字体）
 */
export function hasCodeSyntax(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return /```|~~~|`[^`\n]+`|<code\b|<pre\b/i.test(markdown);
}

/**
 * 检测 Markdown 正文是否包含 `:::poem` 古风诗词卡片指令（排除代码块内的示例文本）
 */
export function hasPoemDirective(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return /^:::poem\b/m.test(stripFencedCodeBlocks(markdown));
}

/**
 * 检测 Markdown 正文是否包含 `::github` 仓库卡片指令（排除代码块内的示例文本）
 */
export function hasGithubDirective(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return /^::github\b/m.test(stripFencedCodeBlocks(markdown));
}

/**
 * 检测 Markdown 正文是否包含提示块指令或 GitHub Admonition 语法（排除代码块内的示例文本）
 */
export function hasAdmonitionDirective(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return /^:::(?:note|tip|important|warning|caution)\b|^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/im.test(
    stripFencedCodeBlocks(markdown),
  );
}

/**
 * 一次性检测 Markdown 正文的富文本特征，用于构建期精准按需注入样式，消除无用首屏渲染阻塞 CSS
 */
export function detectMarkdownFeatures(markdown: string | undefined): MarkdownFeatures {
  return {
    hasMath: hasMathSyntax(markdown),
    hasCode: hasCodeSyntax(markdown),
    hasPoem: hasPoemDirective(markdown),
    hasGithub: hasGithubDirective(markdown),
    hasAdmonition: hasAdmonitionDirective(markdown),
  };
}
