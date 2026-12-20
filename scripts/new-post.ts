/**
 * 新建文章脚手架脚本
 * 用法：pnpm run new-post <文章文件名>
 */
import fs from "node:fs";
import path from "node:path";

/**
 * 生成 YYYY-MM-DD 格式的当天日期字符串
 */
function formatToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const rawFileName = process.argv[2];
if (!rawFileName) {
  console.error("错误：请提供文章文件名。\n用法：pnpm run new-post <filename>");
  process.exit(1);
}

const fileName = /\.mdx?$/i.test(rawFileName) ? rawFileName : `${rawFileName}.md`;
const targetDir = path.join(process.cwd(), "src/content/posts");
const fullPath = path.join(targetDir, fileName);

if (fs.existsSync(fullPath)) {
  console.error(`错误：文章文件已存在：${fullPath}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(fullPath), { recursive: true });

const title = path.basename(fileName, path.extname(fileName));
const content = `---
title: ${title}
published: ${formatToday()}
description: ""
image: ""
tags: []
category: ""
draft: true
lang: "ZH"
---

`;

fs.writeFileSync(fullPath, content, "utf8");
console.log(`已创建文章草稿：${fullPath}`);
