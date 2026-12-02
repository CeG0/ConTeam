import { t } from "../shared/i18n"
import { app } from 'electron'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATED_ITEMS = ['account.json', 'data.json', 'data.json.bak', 'backups', 'pets']

export interface UserDataResolution {
  dir: string
  source: 'local' | 'roaming-fallback'
  copied: boolean
  warning?: string
}

/**
 * Move the small ConTeam data set from %APPDATA% (Roaming) to
 * %LOCALAPPDATA% (Local) as specified by the design document.
 *
 * Only business files are copied; Chromium caches stay untouched. If the
 * copy fails we keep running from the legacy Roaming directory.
 */
export function resolveUserDataDir(): UserDataResolution {
  const roaming = join(app.getPath('appData'), 'ConTeam')
  const localBase =
    process.env.LOCALAPPDATA || join(app.getPath('home'), 'AppData', 'Local')
  const local = join(localBase, 'ConTeam')

  if (!existsSync(roaming)) {
    try {
      mkdirSync(local, { recursive: true })
      return { dir: local, source: 'local', copied: false }
    } catch (error) {
      return {
        dir: roaming,
        source: 'roaming-fallback',
        copied: false,
        warning: t("无法创建本地数据目录：{0}", {"0": (error as Error).message})
      }
    }
  }

  try {
    mkdirSync(local, { recursive: true })
    let copied = false
    for (const item of MIGRATED_ITEMS) {
      const source = join(roaming, item)
      const target = join(local, item)
      if (!existsSync(source) || existsSync(target)) continue
      cpSync(source, target, { recursive: true })
      copied = true
    }
    return { dir: local, source: 'local', copied }
  } catch (error) {
    return {
      dir: roaming,
      source: 'roaming-fallback',
      copied: false,
      warning: t("数据目录迁移失败，继续使用旧目录：{0}", {"0": (error as Error).message})
    }
  }
}
