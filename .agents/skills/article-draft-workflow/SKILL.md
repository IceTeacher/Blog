---
name: article-draft-workflow
description: 管理博客文章的草稿分支全生命周期：新建 `draft/<标题>` 分支并开 Draft PR、处理本地图片上传 PicList 图床与尺寸同步、按版本提交修订、定稿后 Squash 聚合为单个 `feat(posts): ✨ 新增文章《标题》` 提交并合入 `main`。用于新建文章草稿、保存文章新版本或合并发布文章 PR。
---

# 文章草稿分支与聚合合并流程

把一篇文章从初稿到发布隔离在独立的 `draft/<标题>` 分支上迭代：草稿期间每个版本独立提交，定稿合入 `main` 时通过 Squash 聚合为单条 `feat(posts): ✨ 新增文章《<标题>》` 提交。

涉及提交规范细节时以 [`commitlint.config.ts`](../../../commitlint.config.ts) 和根 [`AGENTS.md`](../../../AGENTS.md) 为准。

## 关键约定

- **分支命名**：`draft/<标题>`（与 `src/content/posts/<标题>.md` 同名；Git 与 Astro 均直接支持中文名称）。
- **媒体排版规范**：文中的单图配说明、多图响应式网格与视频嵌入统一使用 `:::gallery` 与 `::video` 指令（`preset="showcase"` 为静音循环演示，`preset="player"` 为默认带控制条播放器），禁止手写无尺寸约束的裸 HTML `<img>`/`<video>` 容器。
- **暂存边界**：显式 `git add src/content/posts/<标题>.md src/assets/media-dimensions.json`（仅在尺寸清单有变动时包含后者）。工具、样式、skill 或配置改动另走 `main` 或独立 PR，不混入文章草稿分支。
- **发布触发**：推送 `main` 会触发 `.github/workflows/ci.yml` 的 `deploy-production`。草稿期间只推 `draft/<标题>`，发布只经 PR Squash 合并。
- **CI 校验**：PR 区间内**每一条**提交都会执行 `commitlint` 与 `git diff --check`，草稿中间提交同样须符合 `type(scope): emoji 中文描述`。
- **本地原图**：不把大体积原图直接提交进公开仓库，也不主动删除用户本地原图备份目录（如 `src/assets/images/<folder>/`）。

## 阶段一：建稿开分支

1. **确认基线与文章文件**：从最新 `main` 切出 `draft/<标题>`（`git check-ref-format --branch "draft/<标题>"` 校验有效）。文章不存在时先运行 `pnpm run new-post <标题>`；已有未跟踪草稿文件时先核对 `frontmatter` 包含 `draft: true`。
2. **处理本地图片**（若文章 `image:` 或正文引用了相对本地路径，如 `../../assets/images/...`）：
   - 探测本地 PicList API：`POST http://127.0.0.1:36677/heartbeat`。
   - **存活**：逐张调用 `POST http://127.0.0.1:36677/upload`，请求体 `{"list":["/abs/path/to/image"]}`（单张串行可避免大图压缩超时并保证文件名与 URL 严格一一对应）；将返回的图床 URL 替换至 frontmatter `image:` 与正文全部引用处；确认文中无残留本地相对路径后执行 `pnpm run sync:media-dims` 更新 `src/assets/media-dimensions.json`。
   - **未运行**：停止提交大图并提示用户先启动 PicList 或明确指定图片处理方式。
3. **验证并提交初稿**：
   - 确认 `git diff --check` 无尾随空格异常，跑静态检查、单元测试与构建：`pnpm run lint && pnpm run format:check && pnpm run typecheck && pnpm run check:lines && pnpm run check:tailwind && pnpm run test:unit && pnpm run build`（`draft: true` 时生产构建不应生成该文章路由）。
   - 仅暂存文章与尺寸清单，以 `feat(posts): ✨ 新增文章《<标题>》初稿` 提交。
4. **推送并创建 Draft PR**：
   ```bash
   git push -u origin "draft/<标题>"
   gh pr create --draft --base main --head "draft/<标题>" \
     --title "feat(posts): ✨ 新增文章《<标题>》" \
     --body "<草稿说明、图片处理记录与 Squash 目标提交标题>"
   ```

## 阶段二：版本迭代

1. 确认当前处于 `draft/<标题>` 分支。
2. 每次完成一个文章版本（结构调整、润色、补图、元信息修改），如新增本地图片先按阶段一步骤 2 上传 PicList 并执行 `pnpm run sync:media-dims`。
3. 显式暂存变更文件并校验 `git diff --cached --check`，单独提交一次：
   - 推荐标题：`docs(posts): 📝 修订文章《<标题>》<改动要点>` 或 `docs(posts): 📝 优化文章《<标题>》<改动要点>`。
   - 用 `pnpm exec commitlint --config commitlint.config.ts` 确认通过后再提交。
4. 推送至远端草稿分支 `git push`，让 PR CI 持续校验每个版本。

## 阶段三：定稿与聚合合并

1. **发布前核对**：
   - 将 frontmatter 中 `draft: true` 改为 `draft: false`，核对 `title`、`published`、`description`、`tags`、`category`、`image`。
   - 确认文中与封面不存在本地图片路径，且 `src/assets/media-dimensions.json` 已覆盖全部外链图片与视频。
   - 若本次有改动，先在 `draft/<标题>` 提交并推送（如 `docs(posts): 📝 定稿文章《<标题>》并标记为可发布`）。
2. **门禁验收**：本地运行 `pnpm run check:all && pnpm run build`，确认生成了 `/posts/<slug>/` 路由，必要时在本地预览核验排版与图片加载；将 Draft PR 转为 Ready（`gh pr ready <pr>`）并确认远端 CI 全绿。
3. **Squash 聚合合入 `main`**：
   ```bash
   gh pr merge <pr> --squash \
     --subject "feat(posts): ✨ 新增文章《<标题>》" \
     --body "" \
     --delete-branch
   ```
   显式传入 `--subject` 与空 `--body`，避免 GitHub 默认把所有草稿提交列表拼入主线提交正文，并确保 `main` 上的单条提交严格符合 `commitlint.config.ts`。
4. **同步本地主线**：合并完成后执行 `git checkout main && git pull --ff-only`，确认 `git log -n 1 --oneline` 为单条 `feat(posts): ✨ 新增文章《<标题>》`。
