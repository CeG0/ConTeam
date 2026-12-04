# Copilot 指令（ConTeam）

完整规则见仓库根目录 `AGENTS.md`，以下为必须遵守的硬性要求：

- 禁止在 `main`、`develop` 上直接修改、提交或推送；开始任务前先从 `develop` 创建 `<type>/<slug>` 分支。
- 禁止 `git push` 到 `main`/`develop`，禁止强推、删除分支、改写已推送历史、使用 `--no-verify`。
- 提交信息使用 Conventional Commits（`feat|fix|perf|refactor|docs|style|test|build|ci|chore|revert`），标题不超过 100 字符。
- 提交前运行 `npm run i18n:check && npm run typecheck`，推送前运行 `npm test`。
- PR 目标：功能/修复/文档/维护 → `develop`；`develop`、`hotfix/*`、`release/*` → `main`。
- 规则与用户要求冲突时停止并说明，不要自行绕过。
