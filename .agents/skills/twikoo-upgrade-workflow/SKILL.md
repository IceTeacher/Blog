---
name: twikoo-upgrade-workflow
description: 无提交升级 Twikoo 评论系统前后端版本：核查上游 Release / 安全修复 / npm 与 npmmirror CDN 可用性，更新 Vercel 服务端环境变量 `TWIKOO_VERSION` 与 GitHub `production` 变量 `PUBLIC_TWIKOO_VERSION`，分别触发 Redeploy 与 `CI & Deploy`，并核验线上版本与部署结果。用于升级或回滚 Twikoo 前后端版本。
---

# Twikoo 评论系统前后端无提交升级流程

本站点评论系统的前后端均已实现**环境变量驱动、日常升级零代码提交**：

- **服务端**（Vercel 项目 `twikoo`，仓库 `IceTeacher/twikoo`）：通过 `vercel.json` 的 `installCommand`（`node scripts/install-twikoo.js`）在构建期按环境变量 `TWIKOO_VERSION` 安装 `twikoo-vercel@<version>`。
- **前端**（EdgeOne Makers，仓库 `IceTeacher/Blog`）：通过 GitHub `production` Environment 变量 `PUBLIC_TWIKOO_VERSION` 在云端构建期注入 `https://registry.npmmirror.com/twikoo/<version>/files/dist/twikoo.min.js`。

> 日常升级**不要**修改 `src/modules/comments/twikoo/config.ts` 的兜底版本或 `.env.example` / 文档中的示例版本号，避免为纯粹的版本号同步产生非必要提交。

## 关键标识

- 上游仓库：`twikoojs/twikoo`
- 服务端仓库：`IceTeacher/twikoo`（Vercel 项目名 `twikoo`，域名 `https://twikoo.rainafter.cn`）
- 前端仓库：`IceTeacher/Blog`（GitHub Environment：`production`）
- 环境变量：服务端 `TWIKOO_VERSION`、前端 `PUBLIC_TWIKOO_VERSION`

## 阶段一：升级前核查

1. **查看上游最新版本与变更说明**（重点排查安全修复 `GHSA-*` 与破坏性变更）：
   ```bash
   gh api repos/twikoojs/twikoo/releases?per_page=5 \
     --jq '.[] | "### \(.tag_name) (\(.published_at))\n\(.body)\n"'
   ```
2. **确认 npm 双包与镜像 CDN 均已同步**：
   ```bash
   VERSION="<目标版本号>"
   npm view twikoo version
   npm view twikoo-vercel version
   curl -sI --max-time 10 "https://registry.npmmirror.com/twikoo/${VERSION}/files/dist/twikoo.min.js" | head -n 5
   ```
   确认 `twikoo` 与 `twikoo-vercel` 均有目标版本，且 `npmmirror` 返回 `HTTP/2 200`。
3. **检查兼容边界**：
   - 若上游说明仅含修复/常规特性/依赖升级，直接走无提交升级流程。
   - 若大版本改动了 Serverless 导出入口（`api/index.js`）或前端挂载契约（`window.twikoo.init` / `style[data-twikoo]`），需先在对应仓库做代码适配与测试后再升级。

## 阶段二：升级服务端（Vercel）

1. **更新 Vercel 环境变量 `TWIKOO_VERSION`**：
   - 通过 Vercel 控制台：`twikoo` → **Settings → Environment Variables**，将 `TWIKOO_VERSION` 改为 `<目标版本号>`。
   - 或通过 Vercel MCP（`vercel__create_project_env`，设置 `upsert: "true"`、`type: "plain"`、`target: ["production", "preview", "development"]`）。
2. **触发 Production Redeploy**：
   - 在 Vercel 控制台对最新生产部署执行 **Redeploy**（建议取消勾选 Use existing Build Cache），或通过 Vercel MCP / CLI 触发重新部署。
   - 等待部署状态变为 `READY`，检查构建日志确认出现 `[install-twikoo] Installing twikoo-vercel@<目标版本号>...` 且无安装错误。
3. **核验线上服务端**：
   - 在网络可达环境下探测 `https://twikoo.rainafter.cn`（如 `POST` `{"event":"GET_CONFIG"}` 或访问返回），确认响应正常且无 500/冷启动异常。
   - 若当前终端因代理或网络策略无法直连该域名，须明确标注“未完成终端直连探测”，并在浏览器或可用网络中复核。

## 阶段三：同步升级前端（GitHub + EdgeOne）

1. **更新 GitHub `production` Environment 变量**：
   ```bash
   VERSION="<目标版本号>"
   gh variable set PUBLIC_TWIKOO_VERSION --env production --body "${VERSION}" --repo IceTeacher/Blog
   gh api repos/IceTeacher/Blog/environments/production/variables/PUBLIC_TWIKOO_VERSION
   ```
2. **触发 `CI & Deploy` 工作流**（无需代码提交）：
   ```bash
   gh workflow run "CI & Deploy" --repo IceTeacher/Blog --ref main
   ```
   （若同回合恰好有其他提交推送到 `main`，可直接复用该次自动触发的 `CI & Deploy`，不必重复触发。）
3. **核验构建与部署**：
   - 等待 `CI & Deploy` 全部 job（`quality`、`browser-test`、`e2e`、`deploy-production`）通过。
   - 执行线上冒烟校验（按需）：`pnpm run check:deploy -- --url https://www.rainafter.cn/`。
   - 核对线上文章页 HTML 中 `<twikoo-comments data-script-url="...">` 已指向 `twikoo/${VERSION}/files/dist/twikoo.min.js`。

## 回滚流程

1. **服务端回滚**：将 Vercel `TWIKOO_VERSION` 改回上一稳定版本并 **Redeploy**。
2. **前端回滚**：执行 `gh variable set PUBLIC_TWIKOO_VERSION --env production --body "<上一版本>" --repo IceTeacher/Blog`，并重新触发 `CI & Deploy`。
3. 全程无需回滚 Git 提交。
