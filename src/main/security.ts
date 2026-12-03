import { safeStorage } from 'electron'

const PREFIX = 'enc:'

export function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function encryptSecret(plain: string): string | null {
  if (!plain) return null
  if (!encryptionAvailable()) return null
  try {
    return PREFIX + safeStorage.encryptString(plain).toString('base64')
  } catch {
    return null
  }
}

export function decryptSecret(value?: string | null): string | null {
  if (!value || !value.startsWith(PREFIX)) return null
  try {
    const buffer = Buffer.from(value.slice(PREFIX.length), 'base64')
    return safeStorage.decryptString(buffer)
  } catch {
    return null
  }
}

export function maskSecret(plain?: string | null): string | undefined {
  if (!plain) return undefined
  if (plain.length <= 4) return '****'
  return `••••${plain.slice(-4)}`
}
