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
const FORCE_FLAGS = new Set(['--force', '--force-with-lease', '--force-if-includes', '-f'])
const DELETE_FLAGS = new Set(['-D', '-d', '--delete'])

/** 粗略的 shell 分词：支持单/双引号，其余按空白切分。 */
function tokenize(text) {
  const tokens = []
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g
  let match
  while ((match = re.exec(text))) {
    if (match[1] !== undefined) tokens.push(match[1].replace(/\\(.)/g, '$1'))
    else if (match[2] !== undefined) tokens.push(match[2])
    else tokens.push(match[3])
  }
  return tokens
}

/** 判断一个 refspec / 分支名是否指向受保护的 main 或 develop。 */
function isProtectedRef(token) {
  const strip = (name) => name.replace(/^refs\/heads\//, '')
  if (strip(token) === 'main' || strip(token) === 'develop') return true
  if (!token.includes(':')) return false
  const [source, target] = token.split(':')
  const sourceName = strip(source)
  const targetName = strip(target ?? '')
  return sourceName === 'main' || sourceName === 'develop' || targetName === 'main' || targetName === 'develop'
}

/** 在受保护分支上判断显式推送目标是否是安全的其他分支。 */
function isSafePushTarget(token) {
  if (token.startsWith('-')) return false
  const target = token.includes(':') ? token.split(':').pop() : token
  if (!target) return false
  const name = target.replace(/^refs\/heads\//, '')
  if (name === 'main' || name === 'develop' || name === 'HEAD') return false
  return /^[A-Za-z0-9._/-]+$/.test(name)
}

/** 返回该子命令之后的参数文本；不是该子命令时返回 null。 */
function gitSub(segment, name) {
  const match = segment.match(new RegExp(GIT_PREFIX + name + String.raw`(?=\s|$)`))
  if (!match) return null
  return segment.slice(match.index + match[0].length)
}

let sawGit = false
// 按 shell 分隔符切段，避免把后续命令里的 main / --force 误算到当前命令
for (const segment of command.split(/\r?\n|;|&&|\|\|/)) {
  const pushArgs = gitSub(segment, 'push')
  const commitArgs = gitSub(segment, 'commit')
  const branchArgs = gitSub(segment, 'branch')
  if (pushArgs === null && commitArgs === null && branchArgs === null) continue
  sawGit = true
  const segmentTokens = tokenize(segment)

  if (pushArgs !== null) {
    const args = tokenize(pushArgs)
    if (args.includes('--no-verify')) {
      deny('仓库规则禁止 --no-verify。请修正问题后正常提交；CI 也会校验。')
    }
    if (segmentTokens.includes('HUSKY=0')) {
      deny('仓库规则禁止使用 HUSKY=0 绕过本地钩子。')
    }
    if (args.some((token) => FORCE_FLAGS.has(token) || token === '--mirror' || token === '--all')) {
      deny('仓库规则禁止强推（--force / --force-with-lease / -f）、--mirror 与 --all。请使用普通 push 并走 PR。')
    }
    if (args.some(isProtectedRef)) {
      deny('禁止直接 push 到 main/develop（包括 --delete 与 refspec）。请在 <type>/<slug> 分支推送并开 PR。')
    }
    if (onProtected) {
      const positional = args.filter((token) => !token.startsWith('-'))
      const refspecs = positional.slice(1) // 第一个非选项参数是 remote
      if (!refspecs.some(isSafePushTarget)) {
        deny(`当前在受保护分支 ${branch}，禁止直接 push。请先创建 <type>/<slug> 分支再推送。`)
      }
    }
  }

  if (commitArgs !== null) {
    const args = tokenize(commitArgs)
    if (args.includes('--no-verify') || args.includes('-n')) {
      deny('仓库规则禁止 --no-verify。请修正问题后正常提交；CI 也会校验。')
    }
    if (segmentTokens.includes('HUSKY=0')) {
      deny('仓库规则禁止使用 HUSKY=0 绕过本地钩子。')
    }
    if (onProtected) {
      deny(`禁止直接在 ${branch} 上提交。请先：git switch -c <type>/<slug> ${branch}`)
    }
  }

  if (branchArgs !== null) {
    const args = tokenize(branchArgs)
    if (args.some((token) => DELETE_FLAGS.has(token)) && args.some(isProtectedRef)) {
      deny('禁止删除本地 main/develop 分支。')
    }
  }
}

if (!sawGit) process.exit(0)
