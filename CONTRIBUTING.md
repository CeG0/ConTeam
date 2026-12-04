# 贡献指南

`main` 保存可发布版本，`develop` 是日常集成分支。两者均为受保护分支，**禁止直接提交、强推或删除**。

欢迎任何形式的贡献：报告问题、提出建议、改进文档、修复缺陷或新增功能。大型改动建议先开 Issue 讨论，避免重复劳动。

## 如何贡献

1. 在 GitHub Issues 中搜索是否已有相同问题；没有则新建，写清复现步骤或需求背景。
2. Fork 仓库或使用分支权限，从 `develop` 创建 `<type>/<slug>` 分支。
3. 完成改动，运行 `npm run i18n:check && npm run typecheck && npm test`。
4. 使用 Conventional Commits 提交，向 `develop` 开 PR 并填写模板。
5. 等待 `ci`、`commitlint`、`pr-meta` 通过和维护者审查；合并方式为 Squash。

## 分支模型

| 分支 | 用途 | 切出 | PR 目标 |
| --- | --- | --- | --- |
| `main` | 可发布版本 | — | — |
| `develop` | 日常集成 | `main` | — |
| `feat/<topic>` | 新功能 | `develop` | `develop` |
| `fix/<topic>` | 普通修复 | `develop` | `develop` |
| `chore/<topic>` | 构建/依赖/CI | `develop` | `develop` |
| `docs/<topic>` | 文档 | `develop` | `develop` |
| `refactor/<topic>` | 重构 | `develop` | `develop` |
| `test/<topic>` | 测试 | `develop` | `develop` |
| `perf/<topic>` | 性能 | `develop` | `develop` |
| `release/<version>` | 发布准备 | `develop` | `main` |
| `hotfix/<topic>` | 线上紧急修复 | `main` | `main`，随后同分支 PR 到 `develop` |

- 功能分支从当前集成分支切出，不要从其他功能分支继续分叉。
- 热修合并到 `main` 后，必须用同一 `hotfix/*` 分支再向 `develop` 开 PR。

## 提交信息

使用 Conventional Commits：`<type>(<scope>)!: <subject>`。

type：`feat` `fix` `perf` `refactor` `docs` `style` `test` `build` `ci` `chore` `revert`。

示例：

```text
feat(plans): 支持按周批量延期计划
fix(i18n): 修复 CRLF 检出导致的语言资源校验失败
chore(release): v1.4.5
```

标题不超过 100 字符、不加句号；破坏性变更使用 `!` 并写 `BREAKING CHANGE:`。PR 标题使用同一格式（默认 Squash，PR 标题会成为目标分支的提交标题）。

## 本地开发

要求 Node.js ≥ 22.12（CI 使用 Node 24）。

```bash
npm ci
npm run dev
```

`npm ci` 会执行 `prepare` 安装 husky 钩子。若未生效：

```bash
npx husky
git config --get core.hooksPath   # 应为 .husky/_
```

提交前：`npm run i18n:check`、`npm run typecheck`；推送前：`npm test`；完整构建：`npm run build`。

## PR 要求

- 目标 `develop`（发布/热修为 `main`）。
- 提交与 PR 标题通过 commitlint。
- CI 的 `ci`、`commitlint`、`pr-meta` 全部通过。
- 使用 **Squash merge**，合并后自动删除来源分支。

## 受保护分支下的合并冲突

统一 Squash 会使 `main` 与 `develop` 的树内容一致但提交历史分叉。`develop → main` 的 PR 对双方各自新增的文件（如 `package.json`、`CONTRIBUTING.md`、`scripts/guard-git.mjs`）可能报 add/add 冲突。

**不要使用 GitHub 网页冲突编辑器**：它会尝试向受保护的 head 分支（`develop`）提交，被 Ruleset 拒绝。正确流程：

```bash
git switch develop && git pull --ff-only
git switch -c release/<name>
git merge origin/main
# 冲突文件保留 develop 版本
git checkout --ours <conflicted-file>
git add <conflicted-file>
git commit -m "chore(repo): 合并 main 并同步 <name>"
git push -u origin release/<name>
```

关闭原 `develop → main` 的 PR，改用 `release/<name> → main` 的新 PR（`pr-meta` 允许 `release/*` 合入 `main`）。

## 发布

1. 从 `develop` 切 `release/<version>`，更新版本号与 CHANGELOG。
2. PR 到 `main`，标题 `chore(release): v<version>`，Squash 合并。
3. 在 `main` 上打标签并推送：
   ```bash
   git tag -a v<version> -m "ConTeam <version>"
   git push origin v<version>
   ```
4. 构建便携版：`npm run dist`，产物为 `release/ConTeam-<version>-portable.exe`（约 106 MB，未签名）。
5. 在 GitHub Releases 创建对应标签的 Release，上传 exe，并在说明中附 SHA256。

- **不要**把 exe 提交进 git：超过 GitHub 单文件 100 MB 限制；Release 附件不受此限制。
- PR 标题必须手动使用 Conventional Commits。GitHub 会根据分支名自动生成标题（如 `Release/v1.4.4`），直接提交会导致 `commitlint` 失败；修改标题后该检查会自动重跑。

## 热修

从 `main` 切 `hotfix/<topic>`，PR 到 `main`，Squash 合并，必要时打标签；再用同一分支 PR 到 `develop`。

## 绕过钩子

`--no-verify`、`HUSKY=0` 可跳过本地钩子，但 CI 仍会检查；**禁止**用绕过方式推受保护分支。

使用 Claude Code 时，项目 `.claude/settings.json` 配置了 `PreToolUse` 守卫（`scripts/guard-git.mjs`），会在命令执行前拒绝直接 push `main`/`develop`、强推、`--no-verify`、在受保护分支直接提交、删除受保护分支等操作。

## 版本快照

V1.4.3、V1.4.4 曾以无共同历史的孤儿分支 `ConTeamV1.4.3`、`ConTeamV1.4.4` 提供，现这些分支已删除，快照改用标签归档：

| 标签 | 内容 |
| --- | --- |
| `v1.4.3-legacy` | V1.4.3 孤儿快照 |
| `v1.4.4-legacy` | V1.4.4 孤儿快照 |

如需把某个快照导入为新基线：

```bash
git switch main && git pull --ff-only
git switch -c chore/import-<version>
git checkout v<version>-legacy -- .   # 只覆盖快照中存在的文件，保留治理文件
# 补回 package.json 的 prepare/husky/commitlint、.gitignore 与 README 治理说明
npm install
npm run i18n:check && npm run typecheck && npm test && npm run build
```

然后 PR 到 `develop`，再走 `develop → main` 发布流程。

## 治理

服务器端规则由组织 Owner 在 GitHub Organization / Repository Settings → Rules 维护。组织级 Ruleset 的 Bypass list 为空，规则对包括管理员在内的所有人生效；只有主动修改/禁用规则本身才能绕过。仓库管理员无权禁用组织级规则。
