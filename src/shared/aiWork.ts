export const AI_WORK_PROVIDERS = ['codex', 'claude', 'workbuddy', 'copilot', 'antigravity', 'gemini'] as const
export type AiWorkProvider = typeof AI_WORK_PROVIDERS[number]
export type AiWorkMode = 'review' | 'managed'
export type AiWorkMissed = 'catch-up' | 'ask' | 'skip'

export interface AiWorkConnectionInput {
  id?: string
  provider: AiWorkProvider
  name: string
  executable: string
  nodeExecutable?: string
  workspace: string
  endpoint?: string
  secret?: string
  clearSecret?: boolean
  workspaceWrite?: boolean
}

export interface AiWorkConnection extends Omit<AiWorkConnectionInput, 'id' | 'secret' | 'clearSecret'> {
  id: string
  revision: string
  verifiedAt?: string
  secretEnc?: string
}

export interface PublicAiWorkConnection extends Omit<AiWorkConnection, 'secretEnc'> {
  hasSecret: boolean
}

export interface AiWorkSchedule {
  time: string
  zone: string
  missed: AiWorkMissed
  allowWhileLocked: boolean
}

export interface AiWorkSpecInput {
  connectionId: string
  instructions: string
  direction: string
  criteria: string
  checkpoints: string
  outputFiles: string[]
  mode: AiWorkMode
  schedule?: AiWorkSchedule
  maxRounds: number
  maxMinutes: number
  maxAgentTokens?: number
  maxReviewTokens?: number
}

export interface AiWorkSpec extends AiWorkSpecInput {
  authorizedAt: string
  authorizedBy: string
  connectionRevision: string
  planVersion: string
  reviewVersion?: string
}

export const AI_WORK_STATUSES = [
  'missed', 'queued', 'running', 'reviewing', 'confirmation',
  'quota', 'ready', 'accepted', 'failed', 'paused', 'cancelled', 'skipped'
] as const
export type AiWorkStatus = typeof AI_WORK_STATUSES[number]

export interface AiWorkArtifact {
  name: string
  path?: string
  url?: string
}

export interface AiWorkRound {
  prompt: string
  sentAt: string
  finishedAt?: string
  output?: string
  artifacts?: AiWorkArtifact[]
  agentTokens?: number
  reviewTokens?: number
  review?: string
}

export interface AiWorkRun {
  id: string
  planId: string
  date: string
  title: string
  source: 'scheduled' | 'manual' | 'imported'
  status: AiWorkStatus
  createdAt: string
  updatedAt: string
  scheduledAt?: string
  startedAt?: string
  acceptedAt?: string
  spec: AiWorkSpec
  sessionId?: string
  rounds: AiWorkRound[]
  nextQuestion?: string
  reason?: string
}

export interface AiWorkState {
  connections: AiWorkConnection[]
  runs: AiWorkRun[]
}

export interface PublicAiWorkState {
  connections: PublicAiWorkConnection[]
  runs: AiWorkRun[]
}

export interface AiWorkAdoption {
  planId: string
  date: string
  sessionId?: string
  result: string
}

export type AiWorkDecision = 'continue' | 'pause' | 'cancel' | 'accept' | 'skip'

export function canAcceptAiWork(run: AiWorkRun): boolean {
  if (run.status === 'ready') return true
  const last = run.rounds.at(-1)
  return ['quota', 'confirmation', 'paused'].includes(run.status) &&
    Boolean(last?.finishedAt && last.output &&
      run.spec.outputFiles.every((path) => last.artifacts?.some((file) => (file.path || file.name) === path)))
}

export const AI_WORK_PROVIDER_NAMES: Record<AiWorkProvider, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  workbuddy: 'WorkBuddy',
  copilot: 'GitHub Copilot',
  antigravity: 'Google Antigravity CLI',
  gemini: 'Gemini CLI'
}
