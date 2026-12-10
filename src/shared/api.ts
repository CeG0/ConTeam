import type { AppLanguage } from './i18n'
import type { HealthDayInput, HealthProfile, HealthRecordInput, HealthSymptomEntryInput, WearableUpdate } from './healthTypes'
import type {
  AiChatStartResult,
  AiDiagnostic,
  AiModelsResult,
  AiStreamChunk,
  AiStreamDone,
  AiStreamError,
  AiTestResult,
  AnalysisKind,
  AssetUpsertInput,
  AuthStatus,
  BackupEntry,
  ChangePasswordInput,
  ConKind,
  RecipeInput,
  FoodBeaconInput,
  LoginInput,
  NavigatePayload,
  PetAction,
  PetEdgeSource,
  PetEdgeUpdate,
  PetMotionTarget,
  PetMotionUpdate,
  PetRuntime,
  PetSettings,
  PlanUpsertInput,
  PublicState,
  RefreshResult,
  RegisterInput,
  ResetPasswordInput,
  SettingsUpdate,
  TickerSearchResult,
  TransactionInput,
  UpdateSecurityInput
} from './types'

export interface AuthResult {
  ok: boolean
  error?: string
  state?: PublicState
}

export interface SecurityQuestionResult {
  ok: boolean
  question?: string
  error?: string
}

export interface BasicResult {
  ok: boolean
  error?: string
}

export interface AnalysisResult extends BasicResult {
  text?: string
  state?: PublicState
}

export interface ExportResult extends BasicResult {
  path?: string
}

export interface ImportResult extends BasicResult {
  state?: PublicState
}

export interface UnlockResult extends BasicResult {
  state?: PublicState
}

export interface AiPreviewResult {
  systemPrompt: string
  scope: import('./types').AiDataScope
  historyCount: number
  warnings: string[]
}

export interface BackupRestoreResult extends BasicResult {
  state?: PublicState
}

export interface ChooseImageResult extends BasicResult {
  imageUrl?: string
}

export interface OccurrenceUpdateInput {
  planId: string
  date: string
  status: 'pending' | 'done' | 'skipped' | 'cancelled' | 'postponed'
  note?: string
  reason?: string
  postponedTo?: string
}

export interface PlanRecordInput {
  planId: string
  date: string
  mode: 'advance' | 'complete' | 'edit'
  /** Conflicts are rejected rather than overwriting newer edits. */
  expectedUpdatedAt?: string
  note?: string
  progress: Array<{ id: string; text: string }>
  newProgress?: string
}

export interface ConTeamApi {
  auth: {
    status(): Promise<AuthStatus>
    register(input: RegisterInput): Promise<AuthResult>
    login(input: LoginInput): Promise<AuthResult>
    logout(): Promise<void>
    lock(): Promise<void>
    unlock(password: string): Promise<UnlockResult>
    changePassword(input: ChangePasswordInput): Promise<BasicResult>
    securityQuestion(username: string): Promise<SecurityQuestionResult>
    resetPassword(input: ResetPasswordInput): Promise<AuthResult>
    updateSecurity(input: UpdateSecurityInput): Promise<BasicResult>
  }
  state: {
    get(): Promise<PublicState | null>
    updateSettings(update: SettingsUpdate): Promise<PublicState>
    setPrivacyScope(setting: import('./types').PrivacySetting, scopeId: string, hidden: boolean): Promise<PublicState>
  }
  assets: {
    upsert(input: AssetUpsertInput): Promise<PublicState>
    remove(id: string): Promise<PublicState>
    openPlatform(id: string): Promise<void>
  }
  finance: {
    addTransaction(input: TransactionInput): Promise<PublicState>
    deleteTransaction(id: string): Promise<PublicState>
    generateAnalysis(kind: AnalysisKind): Promise<AnalysisResult>
    clearChat(con?: ConKind): Promise<PublicState>
    newChat(con?: ConKind): Promise<PublicState>
    restoreArchive(id: string): Promise<PublicState>
    deleteArchive(id: string): Promise<PublicState>
    clearAnalyses(): Promise<PublicState>
  }
  market: {
    search(query: string): Promise<TickerSearchResult[]>
    refresh(): Promise<RefreshResult>
    refreshFx(): Promise<PublicState>
  }
  plans: {
    upsert(input: PlanUpsertInput): Promise<PublicState>
    remove(id: string): Promise<PublicState>
    toggleCheckin(
      planId: string,
      date: string,
      done: boolean
    ): Promise<PublicState>
    setOccurrence(input: OccurrenceUpdateInput): Promise<PublicState>
    updateNote(planId: string, date: string, note: string): Promise<PublicState>
    saveRecord(input: PlanRecordInput): Promise<PublicState>
    cancelFuture(planId: string, fromDate?: string): Promise<PublicState>
  }
  diet: {
    saveRecipe(input: RecipeInput): Promise<PublicState>
    saveBeacon(input: FoodBeaconInput): Promise<PublicState>
    chooseImage(): Promise<ChooseImageResult>
  }
  health: {
    saveProfile(input: HealthProfile): Promise<PublicState>
    saveReadings(input: HealthDayInput): Promise<PublicState>
    saveRecord(input: HealthRecordInput): Promise<PublicState>
    saveSymptomEntry(recordId: string, input: HealthSymptomEntryInput): Promise<PublicState>
    deleteSymptomEntry(recordId: string, entryId: string): Promise<PublicState>
    exportSymptom(recordId: string): Promise<boolean>
    deleteRecord(id: string): Promise<PublicState>
    importExam(): Promise<{ name: string; text: string } | undefined>
    analyzeExam(id: string): Promise<PublicState>
    configureWearable(input: WearableUpdate): Promise<PublicState>
    connectOura(): Promise<{ callback: 'loopback' | 'paste' }>
    finishOura(callbackUrl: string): Promise<PublicState>
    disconnectOura(): Promise<{ revoked: boolean; state: PublicState }>
    syncWearable(date: string): Promise<{ updated: number; state: PublicState }>
    clearDeviceData(): Promise<PublicState>
  }
  reminders: {
    testDaily(): Promise<void>
    testPeriodic(): Promise<void>
    snooze(minutes?: number): Promise<void>
    muteToday(): Promise<void>
    unmuteToday(): Promise<void>
  }
  notifications: {
    markRead(ids?: string[], all?: boolean): Promise<PublicState>
    clear(): Promise<PublicState>
  }
  backups: {
    list(): Promise<BackupEntry[]>
    create(): Promise<BackupEntry[]>
    restore(name: string): Promise<BackupRestoreResult>
  }
  report: {
    prepare(
      options: import('./reportTypes').ReportOptions
    ): Promise<import('./reportTypes').ReportPrepareResult>
    save(token: string): Promise<import('./reportTypes').ReportSaveResult>
    discard(token: string): Promise<void>
  }
  aiWork: {
    saveConnection(input: import('./aiWork').AiWorkConnectionInput): Promise<PublicState>
    testConnection(id: string): Promise<PublicState>
    removeConnection(id: string): Promise<PublicState>
    choosePath(kind: 'executable' | 'workspace'): Promise<string | undefined>
    dispatch(planId: string, date: string): Promise<PublicState>
    adopt(input: import('./aiWork').AiWorkAdoption): Promise<PublicState>
    decide(id: string, action: import('./aiWork').AiWorkDecision, note?: string): Promise<PublicState>
    showArtifact(id: string, path: string): Promise<void>
  }
  ai: {
    saveConfig(update: NonNullable<SettingsUpdate['ai']>): Promise<PublicState>
    test(): Promise<AiTestResult>
    listModels(): Promise<AiModelsResult>
    diagnostics(): Promise<AiDiagnostic[]>
    preview(con?: ConKind): Promise<AiPreviewResult>
    send(text: string, con?: ConKind, options?: import('./aiContracts').ChatOptions): Promise<AiChatStartResult>
    saveWebSearch(input: import('./aiContracts').WebSearchUpdate): Promise<PublicState>
    testWebSearch(): Promise<PublicState>
    chooseAttachment(): Promise<import('./aiContracts').ChatAttachment | undefined>
    removeAttachment(token: string): Promise<void>
    openSource(url: string): Promise<void>
    resolveAction(id: string, approve: boolean): Promise<PublicState>
    setRecordLock(key: string, locked: boolean): Promise<PublicState>
    clearMemory(con: ConKind): Promise<PublicState>
    summarizeMemory(con: ConKind): Promise<AnalysisResult>
    abort(requestId: string): Promise<void>
  }
  pet: {
    runtime(): Promise<PetRuntime>
    context(): Promise<PetRuntime>
    chatSend(text: string, options?: import('./aiContracts').ChatOptions): Promise<BasicResult>
    chatCancel(): Promise<void>
    chatClear(): Promise<void>
    chatPreview(): Promise<AiPreviewResult>
    update(update: Partial<PetSettings>): Promise<PublicState>
    action(action: PetAction): Promise<void>
    clearBubble(): Promise<void>
    chooseImage(): Promise<ChooseImageResult>
    chooseMotion(target: PetMotionTarget): Promise<ChooseImageResult>
    chooseEdgeImage(source: PetEdgeSource): Promise<ChooseImageResult>
    edgePreview(source: PetEdgeSource): Promise<ChooseImageResult>
    updateEdge(update: PetEdgeUpdate): Promise<PublicState>
    installSamples(): Promise<PublicState>
    updateMotions(update: PetMotionUpdate): Promise<PublicState>
    contextMenu(): Promise<void>
    dragStart(): Promise<void>
    dragMove(): void
    dragEnd(): Promise<void>
    setIgnore(ignore: boolean): Promise<void>
    hide(): Promise<void>
    show(): Promise<void>
  }
  app: {
    language(): Promise<AppLanguage>
    version(): Promise<string>
    openDataFolder(): Promise<void>
    exportData(): Promise<ExportResult>
    importData(): Promise<ImportResult>
    quit(): Promise<void>
    openMain(): Promise<void>
    navigate(payload: NavigatePayload): Promise<void>
    seedDemoSnapshots(): Promise<PublicState>
  }
  events: {
    onState(callback: (state: PublicState) => void): () => void
    onAuthChanged(callback: (status: AuthStatus) => void): () => void
    onAiChunk(callback: (event: AiStreamChunk) => void): () => void
    onAiDone(callback: (event: AiStreamDone) => void): () => void
    onAiError(callback: (event: AiStreamError) => void): () => void
    onPetBubble(
      callback: (event: { bubble: import('./types').PetBubble }) => void
    ): () => void
    onPetRuntime(
      callback: (runtime: import('./types').PetRuntime) => void
    ): () => void
    onNavigate(callback: (payload: NavigatePayload) => void): () => void
  }
}
