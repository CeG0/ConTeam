import type { AppLanguage } from './i18n'
import type { HealthFollowUp, HealthState, PublicWearableSettings, WearableSettings } from './healthTypes'
export type CurrencyCode = 'USD' | 'CNY' | 'GBP' | 'HKD' | 'EUR' | 'CUSTOM'
export type AssetType = 'savings' | 'realestate' | 'investment'
export type Market = 'sh' | 'sz' | 'bj' | 'hk' | 'us' | 'of'
export type NativeCurrency = 'CNY' | 'HKD' | 'USD'
export type PetSize = 'sm' | 'md' | 'lg'
export type PetMode = 'auto' | 'economy' | 'plan'
export type Theme = 'light' | 'dark'
export type PlanKind = 'long' | 'daily'
export type FrequencyType = 'once' | 'daily' | 'weekly' | 'interval'
export type TransactionType = 'expense' | 'income'
export type ConKind = 'economy' | 'plans' | 'diet' | 'health'

export interface AiMemorySettings {
  enabled: boolean
  /** 每 N 轮成功且完整的问答总结一次 */
  summaryEvery: number
  shareBetweenCons: boolean
  /** 行为目标 Con，列为允许读取的业务数据来源 */
  dataAccess: Record<ConKind, Record<ConKind, boolean>>
}

export interface AiMemory {
  summary: string
  pending: ChatMessage[]
  updatedAt?: string
  lastError?: string
}

export interface Recipe {
  id: string
  name: string
  tags: string[]
  ingredients: string
  method: string
  notes: string
  image?: string
  status: 'active' | 'retired'
  createdAt: string
  updatedAt: string
}

export interface FoodBeacon {
  id: string
  name: string
  address: string
  rating: number
  notes: string
  image?: string
  status: 'active' | 'invalid'
  createdAt: string
  updatedAt: string
}

export interface RecipeRevision {
  id: string
  recipeId: string
  at: string
  action: 'create' | 'update' | 'retire' | 'restore'
  snapshot: Omit<Recipe, 'image'>
}

export interface DietState {
  recipes: Recipe[]
  beacons: FoodBeacon[]
  revisions: RecipeRevision[]
}
export type AnalysisKind = 'daily' | 'charts' | 'details'
export type PlanPriority = 'low' | 'normal' | 'high'
export type OccurrenceStatus = 'done' | 'skipped' | 'cancelled' | 'postponed'
export type PlanItemStatus = 'pending' | OccurrenceStatus
export type NotificationKind = 'daily-review' | 'task' | 'economy' | 'health' | 'system'

export interface CustomCurrency {
  code: string
  name: string
  rateCNY: number
}

export interface FxRates {
  /** rates[code] = 1 单位该币种 = 多少 CNY */
  rates: Record<string, number>
  updatedAt: string
  source: 'auto' | 'manual' | 'fallback'
}

export interface AiDataScope {
  notes: boolean
  transactions: boolean
  snapshots: boolean
  planTitles: boolean
  history: boolean
  health: boolean
}

export interface AiSettings {
  baseUrl: string
  model: string
  apiKeyEnc?: string
  temperature: number
  autoDaily: boolean
  /** 智谱 GLM-4.5/4.6/4.7 思考模式；默认关闭以避免只返回 reasoning_content */
  thinkingMode?: 'auto' | 'disabled'
  lastTestAt?: string
  dataScope: AiDataScope
  consentAt?: string
  memory: AiMemorySettings
  directPlanActions?: boolean
  webSearchProfiles?: Record<string, import('./aiContracts').StoredWebSearch>
}

export interface PublicAiSettings {
  baseUrl: string
  model: string
  temperature: number
  autoDaily: boolean
  thinkingMode?: 'auto' | 'disabled'
  hasKey: boolean
  apiKeyMask?: string
  lastTestAt?: string
  dataScope: AiDataScope
  consentAt?: string
  memory: AiMemorySettings
  directPlanActions?: boolean
  webSearch?: import('./aiContracts').PublicWebSearch
}

export interface PetSettings {
  name: string
  systemPrompt: string
  shareContext: boolean
  enabled: boolean
  builtinId: string
  customImage?: string
  size: PetSize
  pinned: boolean
  lockPosition: boolean
  x?: number
  y?: number
  mode: PetMode
  activeMode: 'economy' | 'plan' | 'diet' | 'health'
  periodicReminder: boolean
  motions: PetMotions
  edge: PetEdgeSettings
}

export type PetEdgeSide = 'left' | 'right' | 'top' | 'bottom'
export type PetEdgeSource = 'horizontal' | 'vertical'

export interface PetEdgeSettings {
  enabled: boolean
  horizontalImage?: string
  verticalImage?: string
  peek: boolean
  idleHide: boolean
  idleHideSeconds: number
  snappedSide?: PetEdgeSide
}

export type PetEdgeUpdate =
  | { kind: 'enabled'; enabled: boolean }
  | { kind: 'peek'; enabled: boolean }
  | { kind: 'idle-hide'; enabled: boolean }
  | { kind: 'idle-seconds'; seconds: number }
  | { kind: 'remove'; source: PetEdgeSource }

export type PetMotionKind = 'idle' | 'drag' | 'click'
export type PetMotionTarget = { kind: PetMotionKind } | { kind: 'keyword'; keyword: string }
export type PetMotionUpdate =
  | { kind: 'enabled'; enabled: boolean }
  | { kind: 'prompt'; prompt: string }
  | { kind: 'remove'; target: PetMotionTarget }

export interface PetMotions {
  enabled: boolean
  prompt: string
  automatic: Partial<Record<PetMotionKind, string>>
  keywords: Array<{ keyword: string; image: string }>
}

export interface ReminderSettings {
  dailyCheckin: string
  periodicMinutes: number
  quietStart: string
  quietEnd: string
  economyReminders: boolean
  lastDailyCheckinDate?: string
  lastPeriodicAt?: string
  lastEconomyDate?: string
  lastRemindedPlanId?: string
  mutedDate?: string
  minGapMinutes: number
  maxPerTaskPerDay: number
}

export const PRIVACY_SETTINGS = ['hideAmounts', 'hidePlans', 'hideAiChat', 'hideAiAnalysis', 'hideHealth'] as const
export type PrivacySetting = (typeof PRIVACY_SETTINGS)[number]
export type PrivacySettings = Record<PrivacySetting, boolean>

export interface Settings {
  version: number
  language: AppLanguage
  displayCurrency: CurrencyCode
  customCurrency?: CustomCurrency
  fx: FxRates
  ai: AiSettings
  pet: PetSettings
  reminders: ReminderSettings
  privacy: PrivacySettings
  privacyHidden?: Partial<Record<PrivacySetting, string[]>>
  wearable: WearableSettings
  theme: Theme
}

export interface PublicSettings extends Omit<Settings, 'ai' | 'wearable'> {
  ai: PublicAiSettings
  wearable: PublicWearableSettings
}

export interface Quote {
  price: number
  prevClose: number
  change: number
  changePct: number
  at: string
  currency: NativeCurrency
  /** 股票/场外基金；旧数据缺省视为股票 */
  kind?: 'stock' | 'fund'
  /** 场外基金类型：货币基金按 1 元净值估值，并显示万份收益 */
  fundType?: 'money' | 'other'
  /** 货币基金万份收益 */
  yield?: number
  /** 基金净值日期 */
  navDate?: string
  /** 是否为盘中估算净值 */
  estimated?: boolean
}

export interface SavingsMeta {
  kind: 'savings'
  bank: string
  savingsType: string
  /** 定期存款期限（月） */
  termMonths?: number
  annualRate?: number
  /** 利率来源：内置参考或手动 */
  rateSource?: 'reference' | 'manual'
  /** 参考利率截至月份，例如 2026-11 */
  rateAsOf?: string
  /** 用户确认参考利率的时间 */
  rateConfirmedAt?: string
  note?: string
}

export interface RealEstateMeta {
  kind: 'realestate'
  location?: string
  note?: string
}

export interface InvestmentMeta {
  kind: 'investment'
  platformName?: string
  platformUrl?: string
  market: Market
  code: string
  name: string
  nativeCurrency: NativeCurrency
  shares?: number
  costCNY?: number
  quote?: Quote
}

export type AssetMeta = SavingsMeta | RealEstateMeta | InvestmentMeta

export interface Asset {
  id: string
  name: string
  type: AssetType
  /** 统一以 CNY 计；理财有份额时随行情重估 */
  amountCNY: number
  meta: AssetMeta
  updatedAt: string
}

export interface Transaction {
  id: string
  date: string
  type: TransactionType
  category: string
  note?: string
  amount: number
  currency: string
  amountCNY: number
  createdAt: string
  postedDate?: string
  /** 缺省表示历史或仅记账流水；不回放历史扣款 */
  accountId?: string
  accountName?: string
}

export interface Snapshot {
  date: string
  totalCNY: number
  byTypeCNY: Record<AssetType, number>
  byAssetCNY: Record<string, number>
  createdAt: string
  carriedForward?: boolean
}

export interface PlanFrequency {
  type: FrequencyType
  weekdays?: number[]
  intervalDays?: number
}

export interface Plan {
  id: string
  kind: PlanKind
  title: string
  description?: string
  /** 可选项目标签；空值表示未归类。 */
  project?: string
  startDate: string
  endDate?: string
  frequency: PlanFrequency
  priority?: PlanPriority
  healthFollowUp?: HealthFollowUp | 'none'
  cancelledFrom?: string
  createdAt: string
  archived: boolean
  aiWork?: import('./aiWork').AiWorkSpec
}

export interface PlanProgressEntry {
  id: string
  text: string
  createdAt: string
  updatedAt: string
}

export interface Checkin {
  id: string
  planId: string
  /** 原计划日期；延期不修改该字段 */
  date: string
  done: boolean
  status?: OccurrenceStatus
  completedAt?: string
  completedDate?: string
  postponedTo?: string
  /** 完成总结；与 reason 分开，避免覆盖延期原因 */
  note?: string
  progress?: PlanProgressEntry[]
  reason?: string
  updatedAt?: string
}

export interface Analysis {
  id: string
  date: string
  kind: AnalysisKind
  text: string
  model: string
  connection?: string
  metrics: Record<string, number | string | boolean | null>
  createdAt: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  healthRecordId?: string
  /** 输出被截断；仅 UI 提示，不写入正文、不回传给 AI */
  truncated?: boolean
  /** 旧消息未标记时属于经济 Con */
  con?: ConKind
  /** 发送该轮时的数据权限指纹，防止改权限后通过旧聊天再次发送数据 */
  contextKey?: string
  attachmentName?: string
  sources?: import('./aiContracts').ChatSource[]
  searchedAt?: string
}

export interface ChatArchive {
  id: string
  title: string
  messages: ChatMessage[]
  archivedAt: string
  con?: ConKind
}

export interface AppNotification {
  id: string
  kind: NotificationKind
  title: string
  body: string
  createdAt: string
  read: boolean
  readAt?: string
  deliveredAt?: string
  snoozedUntil?: string
  page?: 'economy' | 'plans' | 'health' | 'settings'
  dedupeKey?: string
  planId?: string
  date?: string
}

export interface ReminderLogEntry {
  id: string
  planId?: string
  kind: 'daily-review' | 'task' | 'economy'
  date: string
  at: string
}

export interface BackupEntry {
  name: string
  kind: 'daily' | 'weekly'
  date: string
  size: number
  schemaVersion: number
  counts: {
    assets: number
    transactions: number
    snapshots: number
    plans: number
    checkins: number
    chat: number
    recipes?: number
    beacons?: number
  }
}

export interface AppState {
  petChat: ChatMessage[]
  settings: Settings
  assets: Asset[]
  transactions: Transaction[]
  snapshots: Snapshot[]
  plans: Plan[]
  checkins: Checkin[]
  analyses: Analysis[]
  chat: ChatMessage[]
  chatArchives: ChatArchive[]
  aiMemories: Record<ConKind, AiMemory>
  diet: DietState
  health: HealthState
  notifications: AppNotification[]
  reminderLog: ReminderLogEntry[]
  aiAutomation?: import('./aiContracts').AiAutomationState
  aiWork?: import('./aiWork').AiWorkState
}

export interface PersistedData extends AppState {
  schemaVersion: number
}

export interface TodayView {
  expenseCNY: number
  incomeCNY: number
  expenseDisplay: number
  incomeDisplay: number
  expenseCount: number
  incomeCount: number
}

export interface CategoryDelta {
  valueCNY: number
  valueDisplay: number
  changeCNY: number
  changeDisplay: number
  changePct: number | null
}

export interface DeltaView {
  hasBaseline: boolean
  baselineDate?: string
  totalCNY: number
  totalDisplay: number
  changeCNY: number
  changeDisplay: number
  changePct: number | null
  byType: Record<AssetType, CategoryDelta>
}

export interface AssetView {
  asset: Asset
  displayAmount: number
  changePct?: number
  quoteAt?: string
}

export interface PlanCheckItem {
  planId: string
  title: string
  /** 原计划日期（checkin key） */
  date: string
  /** 当前展示/执行日期；延期时不同于 date */
  currentDate: string
  kind: PlanKind
  priority: PlanPriority
  status: PlanItemStatus
  postponedFrom?: string
  completedAt?: string
  completedDate?: string
  note?: string
  reason?: string
  progress?: PlanProgressEntry[]
  updatedAt?: string
}

export interface WeekDayStat {
  date: string
  due: number
  done: number
}

export interface PlanSummary {
  todayDue: number
  todayDone: number
  todayUnfinished: PlanCheckItem[]
  todayMovedIn: PlanCheckItem[]
  todaySkipped: PlanCheckItem[]
  todayCancelled: PlanCheckItem[]
  todayPostponedOut: PlanCheckItem[]
  todayActualDone: PlanCheckItem[]
  overdue: PlanCheckItem[]
  recentMissed: PlanCheckItem[]
  longTermAvgProgress: number
  week: WeekDayStat[]
}

export interface DerivedSummary {
  totalCNY: number
  totalDisplay: number
  displayCurrency: string
  today: TodayView
  delta: DeltaView
  assets: AssetView[]
  planSummary: PlanSummary
}

export interface PublicState {
  username: string
  settings: PublicSettings
  assets: Asset[]
  transactions: Transaction[]
  snapshots: Snapshot[]
  plans: Plan[]
  checkins: Checkin[]
  analyses: Analysis[]
  chat: ChatMessage[]
  chatArchives: ChatArchive[]
  aiMemories: Record<ConKind, AiMemory>
  diet: DietState
  health: HealthState
  notifications: AppNotification[]
  derived: DerivedSummary
  aiActions?: import('./aiContracts').PublicAiAction[]
  aiLocks?: string[]
  aiWork?: import('./aiWork').PublicAiWorkState
}

export interface AuthStatus {
  hasAccount: boolean
  loggedIn: boolean
  locked: boolean
  username?: string
}

export interface RegisterInput {
  username: string
  password: string
  confirmPassword: string
  securityQuestion: string
  securityAnswer: string
}

export interface LoginInput {
  username: string
  password: string
}

export interface ChangePasswordInput {
  username: string
  oldPassword: string
  newPassword: string
}

export interface ResetPasswordInput {
  username: string
  securityAnswer: string
  newPassword: string
}

export interface UpdateSecurityInput {
  password: string
  securityQuestion: string
  securityAnswer: string
}

export interface TickerSearchResult {
  market: Market
  code: string
  rawCode: string
  name: string
  type: string
  currency: NativeCurrency
  /** 场外基金类型；股票结果为空 */
  fundType?: 'money' | 'other'
}

export type PetActionKind =
  | 'open-economy'
  | 'open-plans'
  | 'add-transaction'
  | 'refresh-quotes'
  | 'open-main'
  | 'checkin'
  | 'snooze'
  | 'mute-today'
  | 'dismiss'
  | 'ai-chat'
  | 'context-menu'
  | 'open-settings'

export interface PetAction {
  id: string
  label: string
  kind: PetActionKind
  payload?: string
}

export interface PetBubble {
  kind?: 'chat'
  system?: boolean
  busy?: boolean
  error?: boolean
  truncated?: boolean
  id: string
  title?: string
  text: string
  actions: PetAction[]
  autoHideMs?: number
  tone?: 'info' | 'warn' | 'success'
  sources?: import('./aiContracts').ChatSource[]
  searchedAt?: string
}

export interface PetEdgeRuntime {
  side: PetEdgeSide
  peeking: boolean
  animating: boolean
  imageUrl?: string
  mirror: 'none' | 'x' | 'y'
}

export interface PetRuntime {
  language: AppLanguage
  bubble: PetBubble | null
  mode: PetSettings['activeMode']
  settings: Omit<PetSettings, 'systemPrompt' | 'customImage' | 'motions' | 'edge'>
  customImageUrl?: string
  automaticMotionImages?: Partial<Record<PetMotionKind, string>>
  clickMotionMs?: number
  keywordMotion?: { id: string; imageUrl: string }
  edge?: PetEdgeRuntime
  loggedIn: boolean
  locked: boolean
  paused: boolean
  hideAmounts: boolean
  hideAiChat: boolean
  webSearch?: Pick<import('./aiContracts').PublicWebSearch, 'verifiedAt' | 'defaultOn' | 'endpoint'>
  aiPending?: number
}

export interface AiUsage {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  reasoningTokens?: number
}

export interface AiDiagnostic {
  at: string
  kind: 'chat' | 'test' | 'analysis' | 'report' | 'work'
  requestId?: string
  model: string
  /** 只保留 origin + path，不含 query/key */
  baseUrl: string
  stream: boolean
  maxTokens?: number
  thinkingMode?: 'auto' | 'disabled'
  attempt?: number
  elapsedMs?: number
  status?: number
  contentType?: string
  responseUrl?: string
  redirected?: boolean
  responseId?: string
  serverModel?: string
  frames?: number
  sawDone?: boolean
  sawUsage?: boolean
  contentChars: number
  reasoningChars: number
  finishReason?: string
  usage?: AiUsage
  error?: string
  empty: boolean
  /** 是否判定为截断/不完整（finish_reason length、预算耗尽、提前 EOF 等） */
  incomplete?: boolean
}

export interface AiTestResult {
  ok: boolean
  message: string
  models?: string[]
  baseUrlUsed?: string
  modelVerified?: boolean
  diagnostic?: AiDiagnostic
}

export interface AiModelsResult {
  ok: boolean
  message: string
  models: string[]
  baseUrlUsed?: string
  source?: 'remote' | 'merged' | 'curated'
}

export interface RefreshResult {
  state: PublicState
  updated: number
  failed: string[]
  message?: string
}

export interface AiChatStartResult {
  requestId?: string
  error?: string
}

export interface AiStreamChunk {
  requestId: string
  delta: string
  /** 用完整回退答案替换当前流式文本，而不是追加 */
  replace?: boolean
}

export interface AiStreamDone {
  requestId: string
  text: string
  state: PublicState
}

export interface AiStreamError {
  requestId: string
  error: string
  diagnostic?: AiDiagnostic
}

export interface NavigatePayload {
  page: ConKind | 'settings'
  tab?:
    | 'overview'
    | 'charts'
    | 'details'
    | 'account'
    | 'ai'
    | 'currency'
    | 'pet'
    | 'wearable'
    | 'reminders'
    | 'data'
  dialog?: 'transaction' | 'asset' | 'plan'
}

export interface SettingsUpdate {
  language?: AppLanguage
  displayCurrency?: CurrencyCode
  customCurrency?: CustomCurrency | null
  fxRates?: Record<string, number>
  theme?: Theme
  ai?: {
    baseUrl?: string
    model?: string
    temperature?: number
    autoDaily?: boolean
    thinkingMode?: 'auto' | 'disabled'
    apiKey?: string
    clearKey?: boolean
    dataScope?: Partial<AiDataScope>
    consent?: boolean
    directPlanActions?: boolean
    memory?: Partial<Omit<AiMemorySettings, 'dataAccess'>> & {
      dataAccess?: Partial<Record<ConKind, Partial<Record<ConKind, boolean>>>>
    }
  }
  privacy?: Partial<PrivacySettings>
  pet?: Partial<PetSettings>
  reminders?: Partial<ReminderSettings>
}

export interface AssetUpsertInput {
  id?: string
  name: string
  type: AssetType
  /** 以当前显示币种录入的金额；理财有份额时忽略 */
  amount?: number
  meta:
    | {
        kind: 'savings'
        bank: string
        savingsType: string
        termMonths?: number
        annualRate?: number
        rateSource?: 'reference' | 'manual'
        rateAsOf?: string
        rateConfirmedAt?: string
        note?: string
      }
    | { kind: 'realestate'; location?: string; note?: string }
    | {
        kind: 'investment'
        platformName?: string
        platformUrl?: string
        market: Market
        code: string
        name: string
        shares?: number
        cost?: number
        manualAmount?: number
      }
}

export interface TransactionInput {
  date: string
  type: TransactionType
  category: string
  note?: string
  /** 以当前显示币种录入 */
  amount: number
  accountId?: string
}

export type RecipeInput = Omit<Recipe, 'id' | 'createdAt' | 'updatedAt'> & {
  id?: string
}
export type FoodBeaconInput = Omit<
  FoodBeacon,
  'id' | 'createdAt' | 'updatedAt'
> & { id?: string }

export interface PlanUpsertInput {
  id?: string
  kind: PlanKind
  title: string
  description?: string
  project?: string
  startDate: string
  endDate?: string
  frequency: PlanFrequency
  priority?: PlanPriority
  aiWork?: import('./aiWork').AiWorkSpecInput | null
  healthFollowUp?: Plan['healthFollowUp'] | 'auto'
}
