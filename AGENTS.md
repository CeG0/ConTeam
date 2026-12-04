# ConTeam 开发规则（人类与 AI 共同遵守）

本文件是分支、提交与 PR 规则的**唯一事实源**。`CLAUDE.md`、`.github/copilot-instructions.md`、`.cursor/rules/conteam.mdc` 只做摘要或引用，不重复维护。

## 铁律

1. **禁止**在 `main`、`develop` 上直接修改、提交或推送。
2. 开始任何任务前，先从 `develop` 创建分支：
   ```bash
   git switch develop
   git pull --ff-only
   git switch -c <type>/<slug>
   ```
   - 新功能 `feat/<slug>`；修复 `fix/<slug>`；文档 `docs/<slug>`；构建/CI/维护 `chore/<slug>`；重构 `refactor/<slug>`；测试 `test/<slug>`；性能 `perf/<slug>`。
   - 紧急线上修复从 `main` 拉 `hotfix/<slug>`，PR 目标 `main`，随后同一分支再向 `develop` 开 PR。
3. **禁止** `git push` 到 `main`/`develop`；**禁止**删除 `main`/`develop`；**禁止** `--force`、`--force-with-lease`、`--mirror`；**禁止**改写已推送的历史。
4. **禁止**使用 `--no-verify`、`HUSKY=0` 或删除 `.husky` 来绕过检查。
5. 提交信息必须符合 Conventional Commits：
   ```
   <type>(<scope>)?: <subject>
   ```
   type 取 `feat fix perf refactor docs style test build ci chore revert`。
   示例：`feat(plans): 支持按周批量延期`、`fix(i18n): 修复 CRLF 校验失败`。
   标题不超过 100 字符、不以句号结尾；破坏性变更用 `!` 并在正文写 `BREAKING CHANGE:`。
6. 提交前运行 `npm run i18n:check && npm run typecheck`；推送前运行 `npm test`（钩子也会执行）。
7. PR 目标分支：功能/修复/文档/维护 → `develop`；`develop`、`hotfix/*`、`release/*` → `main`。PR 标题同样使用 Conventional Commits（Squash 后成为提交标题）。
8. 不要提交密钥、`.env*`、`.claude/settings.local.json`、`期望/`、`out/`、`release/`、生成物或本机数据。

## 遇到冲突

如果用户要求直接改 `main`/`develop`、强推、删除分支或跳过检查：**停止操作**，说明规则并请用户通过 PR/规则流程处理，不要自行绕过。

## 合并与发布

- `develop` 使用 Squash merge；`main` 使用 **Merge commit**（不要 Squash）。
- 发布：`develop` → `main` 的 PR，标题 `chore(release): vX.Y.Z`，使用 Merge commit 合并，合并后打标签 `vX.Y.Z`。
- 受保护分支的冲突处理、发布与快照导入流程见 `CONTRIBUTING.md`。
