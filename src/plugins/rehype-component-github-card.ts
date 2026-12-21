import type { Element, ElementContent } from "hast";
import { h } from "hastscript";

/**
 * 渲染 GitHub 仓库卡片指令 `::github{repo="owner/repo"}`
 *
 * Why: 避免在 Markdown HTML 中直接拼接内联 `<script>` 发起同步请求（既污染正文 HTML，
 * 又会在未滚动到卡片位置时立即触发外部 API 调用且易在切页时重复执行）；
 * 改为输出语义化自定义元素 `<github-repo-card>`，由独立群岛在进入视口时按需拉取并写入会话缓存。
 */
export function GithubCardComponent(
  properties: Record<string, string | undefined>,
  children: ElementContent[],
): Element {
  if (Array.isArray(children) && children.length !== 0) {
    return h("div", { class: "hidden" }, [
      'Invalid directive. ("github" directive must be leaf type "::github{repo="owner/repo"}")',
    ]);
  }

  const repo = properties.repo?.trim();
  if (!repo || !repo.includes("/")) {
    return h("div", { class: "hidden" }, 'Invalid repository. ("repo" attribute must be in the format "owner/repo")');
  }

  const [owner, repoName] = repo.split("/");

  const titleBar = h("div", { class: "gc-titlebar" }, [
    h("div", { class: "gc-titlebar-left" }, [
      h("div", { class: "gc-owner" }, [
        h("div", { class: "gc-avatar", "data-gc-avatar": "" }),
        h("div", { class: "gc-user" }, owner),
      ]),
      h("div", { class: "gc-divider" }, "/"),
      h("div", { class: "gc-repo" }, repoName),
    ]),
    h("div", { class: "github-logo" }),
  ]);

  const description = h("div", { class: "gc-description", "data-gc-description": "" }, "正在获取项目信息…");

  const infoBar = h("div", { class: "gc-infobar" }, [
    h("div", { class: "gc-stars", "data-gc-stars": "" }, "--"),
    h("div", { class: "gc-forks", "data-gc-forks": "" }, "--"),
    h("div", { class: "gc-license", "data-gc-license": "" }, "--"),
    h("span", { class: "gc-language", "data-gc-language": "" }, ""),
  ]);

  return h("github-repo-card", { "data-repo": repo }, [
    h(
      "a",
      {
        class: "card-github fetch-waiting no-styling",
        href: `https://github.com/${repo}`,
        target: "_blank",
        rel: "noopener noreferrer",
        "data-gc-card": "",
      },
      [titleBar, description, infoBar],
    ),
  ]);
}
