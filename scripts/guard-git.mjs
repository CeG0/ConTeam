#!/usr/bin/env node
// Claude Code PreToolUse 守卫：在 AI 执行危险 git 操作前直接拒绝。
// 规则来源见 AGENTS.md / CONTRIBUTING.md。
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason
      }
    }) + '\n'
  )
  process.exit(0)
}

let payload
try {
  payload = JSON.parse(readFileSync(0, 'utf8'))
} catch {
  // 输入不是合法 JSON 时不干预
  process.exit(0)
}

const tool = payload?.tool_name
if (tool !== 'Bash' && tool !== 'PowerShell') process.exit(0)

const command = String(payload?.tool_input?.command ?? '')
if (!command.trim()) process.exit(0)

const cwd = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()

let branch = ''
try {
  branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd,
    encoding: 'utf8',
    timeout: 2000,
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim()
} catch {
  // 不在 git 仓库内：只做命令文本层面的检查
}

const onProtected = branch === 'main' || branch === 'develop'
// 兼容 `git -c k=v push` / `git -C dir push`
const GIT_PREFIX = String.raw`(?:^|[;&|()\s])git\s+(?:(?:-c|-C)\s+\S+\s+)*`
const isPush = new RegExp(GIT_PREFIX + String.raw`push(?=\s|$)`).test(command)
const isCommit = new RegExp(GIT_PREFIX + String.raw`commit(?=\s|$)`).test(command)
const isBranch = new RegExp(GIT_PREFIX + String.raw`branch(?=\s|$)`).test(command)
if (!isPush && !isCommit && !isBranch) process.exit(0)

const hasForce = /(^|\s)(?:--force(?:-with-lease|-if-includes)?|-f)(?=\s|$)/.test(command)
const hasMirror = /(^|\s)--mirror(?=\s|$)/.test(command)
const hasAll = /(^|\s)--all(?=\s|$)/.test(command)
const hasNoVerify =
  /(^|\s)--no-verify(?=\s|$)/.test(command) || (isCommit && /(^|\s)-n(?=\s|$)/.test(command))
const huskyOff = /(^|\s)HUSKY=0(?=\s|$)/.test(command)
const PROTECTED_REF = /(^|[\s:='"])(?:refs\/heads\/)?(?:main|develop)(?=$|[\s:='"])/

if ((isPush || isCommit) && hasNoVerify) {
  deny('仓库规则禁止 --no-verify。请修正问题后正常提交；CI 也会校验。')
}
if ((isPush || isCommit) && huskyOff) {
  deny('仓库规则禁止使用 HUSKY=0 绕过本地钩子。')
}
if (isPush && (hasForce || hasMirror || hasAll)) {
  deny('仓库规则禁止强推（--force / --force-with-lease / -f）、--mirror 与 --all。请使用普通 push 并走 PR。')
}

if (isPush) {
  const match = command.match(new RegExp(GIT_PREFIX + String.raw`push(?=\s|$)`))
  const after = match ? command.slice(match.index + match[0].length) : ''

  if (PROTECTED_REF.test(after)) {
    deny('禁止直接 push 到 main/develop（包括 --delete 与 refspec）。请在 <type>/<slug> 分支推送并开 PR。')
  }

  if (onProtected) {
    const tokens = after
      .split(/\s+/)
      .filter(Boolean)
      .filter((token) => !token.startsWith('-'))
    const refspecs = tokens.slice(1) // 第一个非选项参数是 remote
    const hasSafeRefspec = refspecs.some((token) => {
      const target = token.includes(':') ? token.split(':').pop() : token
      if (!target) return false
      const name = target.replace(/^refs\/heads\//, '')
      if (name === 'main' || name === 'develop' || name === 'HEAD') return false
      return /^[A-Za-z0-9._/-]+$/.test(name)
    })
    if (!hasSafeRefspec) {
      deny(`当前在受保护分支 ${branch}，禁止直接 push。请先创建 <type>/<slug> 分支再推送。`)
    }
  }
}

if (isCommit && onProtected) {
  deny(`禁止直接在 ${branch} 上提交。请先：git switch -c <type>/<slug> ${branch}`)
}

if (isBranch && /(^|\s)(?:-D|-d|--delete)(?=\s|$)/.test(command) && PROTECTED_REF.test(command)) {
  deny('禁止删除本地 main/develop 分支。')
}
