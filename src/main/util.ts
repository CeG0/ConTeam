import { t } from "../shared/i18n"
import { open, readFile, rename, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function readJsonFile<T>(file: string): Promise<T | null> {
  try {
    const text = await readFile(file, 'utf8')
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

export async function readJsonFileStrict<T>(file: string): Promise<T> {
  const text = await readFile(file, 'utf8')
  return JSON.parse(text) as T
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  let lastError: unknown
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      lastError = error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY') break
      await sleep(60 * (attempt + 1))
    }
  }
  throw lastError
}

export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  const tmp = `${file}.tmp`
  const text = JSON.stringify(data, null, 2)
  const handle = await open(tmp, 'w')
  try {
    await handle.writeFile(text, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  await renameWithRetry(tmp, file)
}

export async function safeRemove(file: string): Promise<void> {
  try {
    await rm(file, { force: true })
  } catch {
    // ignore
  }
}

export function fileExists(file: string): boolean {
  return existsSync(file)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function randomId(prefix = ''): string {
  return `${prefix}${randomUUID()}`
}

export function asErrorMessage(error: unknown, fallback = t("操作失败")): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return fallback
}
