import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\test-conteam'
  },
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}))

describe('local account hashing', () => {
  it('hashes and verifies secrets without storing plaintext', async () => {
    const { hashSecret, verifySecret, normalizeAnswer, normalizeUsername } = await import(
      '../src/main/auth'
    )
    const hash = await hashSecret('ConTeam2026')
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/)
    expect(hash).not.toContain('ConTeam2026')
    expect(await verifySecret('ConTeam2026', hash)).toBe(true)
    expect(await verifySecret('wrong-password', hash)).toBe(false)
    expect(normalizeUsername('  TestUser  ')).toBe('testuser')
    expect(normalizeAnswer('  Mi Mi  ')).toBe('mi mi')
  }, 20_000)

  it('produces a different hash for each salt', async () => {
    const { hashSecret } = await import('../src/main/auth')
    const a = await hashSecret('same-secret')
    const b = await hashSecret('same-secret')
    expect(a).not.toBe(b)
  }, 20_000)
})
