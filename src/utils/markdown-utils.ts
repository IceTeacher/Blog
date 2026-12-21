/**
 * 构建期 Markdown 文本特征检测工具
 */

/**
 * 检测 Markdown 正文是否包含 KaTeX 数学公式语法
 *
 * Why: 用于构建期按需注入 `katex.css`，使不含公式的文章页与列表页免于加载 ~25KB 的公式样式与字体声明。
 */
export function hasMathSyntax(markdown: string | undefined): boolean {
  if (!markdown) return false;
  // 移除围栏代码块与行内代码，避免误判 shell/JS 中的 `$` 变量符号
  const withoutCodeBlocks = markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
  return /\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/.test(withoutCodeBlocks);
}
