import type { UserConfig } from "@commitlint/types";

/**
 * Commitlint 提交信息规范配置
 *
 * Why: 强制全仓提交遵循 `type(scope): emoji 中文描述` 契约，
 * 保证提交历史在终端、GitHub 与自动化变更日志中具备一致的模块可追溯性与中文可读性。
 */
const types = [
  ["feat", "✨", "新增功能"],
  ["fix", "🐛", "修复缺陷"],
  ["docs", "📝", "文档更新"],
  ["style", "🎨", "格式调整"],
  ["refactor", "♻️", "代码重构"],
  ["perf", "⚡️", "性能提升"],
  ["test", "✅", "测试相关"],
  ["chore", "🔨", "开发工具与构建"],
] as const;

const typeEmojiMap = new Map<string, string>(types.map(([type, emoji]) => [type, emoji]));

const scopes = [
  "posts",
  "content",
  "layout",
  "components",
  "islands",
  "comments",
  "styles",
  "config",
  "plugins",
  "utils",
  "i18n",
  "assets",
  "seo",
  "scripts",
  "tests",
  "docs",
  "dev-workflow",
  "ci-cd",
  "deps",
];

export default {
  extends: ["@commitlint/config-conventional"],
  plugins: [
    {
      rules: {
        "subject-chinese-emoji": ({ type, subject }: { type?: unknown; subject?: unknown }) => {
          if (typeof subject !== "string") {
            return [false, "提交 subject 必须以 emoji 开头、后接空格，并包含中文描述"];
          }
          const match = /^(\p{Extended_Pictographic}(?:\uFE0F)?) .+[\u3400-\u9FFF\uF900-\uFAFF]/u.exec(subject);
          if (!match) {
            return [false, "提交 subject 必须以 emoji 开头、后接空格，并包含中文描述"];
          }
          const expectedEmoji = typeof type === "string" ? typeEmojiMap.get(type) : undefined;
          const actualEmoji = match[1];
          // Why: 仅校验“开头是任意 emoji”会放行错配提交，这里强绑定 type 与唯一规范 emoji。
          if (expectedEmoji && actualEmoji !== expectedEmoji) {
            return [false, `提交 type "${type}" 必须使用 emoji "${expectedEmoji}"，当前为 "${actualEmoji}"`];
          }
          return [true];
        },
      },
    },
  ],
  rules: {
    "type-enum": [2, "always", types.map(([type]) => type)],
    "scope-enum": [2, "always", scopes],
    "scope-empty": [2, "never"],
    "subject-chinese-emoji": [2, "always"],
  },
  prompt: {
    types: types.map(([value, emoji, description]) => ({
      value,
      emoji,
      name: `${value}: ${emoji} ${description}`,
    })),
    scopes,
    useEmoji: true,
  },
} satisfies Omit<UserConfig, "prompt"> & { prompt: object };
