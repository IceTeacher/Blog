import type { MarkdownFeatures } from "./types";

const FENCED_CODE_RE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const MATH_RE = /\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/;
const CODE_RE = /```|~~~|`[^`\n]+`|<code\b|<pre\b/i;
const POEM_RE = /^:::poem\b/m;
const GITHUB_RE = /^::github\b/m;
const ADMONITION_RE = /^:::(?:note|tip|important|warning|caution)\b|^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/im;
const MEDIA_DIRECTIVE_RE = /^(?::::gallery|::video)\b/m;

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(FENCED_CODE_RE, "");
}

/**
 * 检测 Markdown 正文是否包含 KaTeX 数学公式语法
 *
 * Why: 用于构建期按需注入 `katex.css`，使不含公式的文章页与列表页免于加载 ~25KB 的公式样式与字体声明。
 */
export function hasMathSyntax(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return MATH_RE.test(stripFencedCodeBlocks(markdown).replace(INLINE_CODE_RE, ""));
}

/**
 * 检测 Markdown 正文是否包含代码块或行内代码（按需加载 JetBrains Mono 字体）
 */
export function hasCodeSyntax(markdown: string | undefined): boolean {
  if (!markdown) return false;
  return CODE_RE.test(markdown);
}

/**
 * 单趟剥离围栏代码块后一次性探测全部 Markdown 富文本与自定义节点特征
 *
 * Why: 原先每个特征函数各自全篇执行一次 `stripFencedCodeBlocks`，单篇文章重复 4 次正则回溯；
 * 此处仅剥离一次围栏代码块并在内存复用，保证构建期 O(N) 线性扫描且由 `MarkdownNodeStyles.astro` 按需注入 CSS。
 */
export function detectMarkdownFeatures(markdown: string | undefined): MarkdownFeatures {
  if (!markdown) {
    return {
      hasMath: false,
      hasCode: false,
      hasPoem: false,
      hasGithub: false,
      hasAdmonition: false,
      hasMedia: false,
    };
  }

  const hasCode = CODE_RE.test(markdown);
  const withoutCodeBlocks = stripFencedCodeBlocks(markdown);

  return {
    hasMath: MATH_RE.test(withoutCodeBlocks.replace(INLINE_CODE_RE, "")),
    hasCode,
    hasPoem: POEM_RE.test(withoutCodeBlocks),
    hasGithub: GITHUB_RE.test(withoutCodeBlocks),
    hasAdmonition: ADMONITION_RE.test(withoutCodeBlocks),
    hasMedia: MEDIA_DIRECTIVE_RE.test(withoutCodeBlocks),
  };
}
