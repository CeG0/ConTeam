# ConTeam

@AGENTS.md

## 快速规则

- 开始任何开发任务前，先在 `develop` 上创建 `<type>/<slug>` 分支。
- 禁止直接在 `main`/`develop` 提交或推送，禁止强推和删除分支。
- 提交信息使用 Conventional Commits；提交前运行 `npm run i18n:check && npm run typecheck`。
- 需要绕过钩子或受保护分支规则时，停止并向用户确认。
