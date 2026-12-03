import { app } from 'electron'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'

export function userDataDir(): string {
  return app.getPath('userData')
}

export const paths = {
  account: () => join(userDataDir(), 'account.json'),
  data: () => join(userDataDir(), 'data.json'),
  dataBackup: () => join(userDataDir(), 'data.json.bak'),
  backupsDir: () => join(userDataDir(), 'backups'),
  petsDir: () => join(userDataDir(), 'pets'),
  reportsTmpDir: () => join(userDataDir(), 'reports-tmp')
}

export async function ensureDataDirs(): Promise<void> {
  await mkdir(userDataDir(), { recursive: true })
  await mkdir(paths.backupsDir(), { recursive: true })
  await mkdir(paths.petsDir(), { recursive: true })
  await mkdir(paths.reportsTmpDir(), { recursive: true })
}

export function resourcePath(...parts: string[]): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'resources')
  return join(base, ...parts)
}

export function buildPath(...parts: string[]): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'build')
  return join(base, ...parts)
}
