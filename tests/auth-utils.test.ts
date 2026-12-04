import { beforeAll, describe, expect, it } from 'vitest'
import { getAuthConfig } from '../server/utils/auth-config'
import { isAllowedOrigin, requiresOriginCheck } from '../server/utils/origin'
import { hashPassword, verifyPassword } from '../server/utils/password'
import { LoginRateLimiter } from '../server/utils/rate-limit'

const VALID_SALT_HEX = 'ab'.repeat(16)
const VALID_HASH_HEX = 'cd'.repeat(64)
const VALID_STORED_HASH = `scrypt:32768:8:1:${VALID_SALT_HEX}:${VALID_HASH_HEX}`
const VALID_SESSION_SECRET = 's'.repeat(32)

function captureErrorMessage(action: () => unknown): string {
  try {
    action()
  } catch (error) {
    if (error instanceof Error) {
      return error.message
    }

    throw error
  }

  throw new Error('Expected the action to throw')
}

describe('password utilities', () => {
  let storedHash: string

  beforeAll(async () => {
    storedHash = await hashPassword('correct horse battery staple')
  })

  it('imports the module and hashes and verifies a password', async () => {
    expect(storedHash).not.toContain('$')

    const parts = storedHash.split(':')
    expect(parts).toHaveLength(6)
    expect(parts[0]).toBe('scrypt')
    expect(parts[1]).toBe('32768')
    expect(parts[2]).toBe('8')
    expect(parts[3]).toBe('1')
    expect(parts[4]).toMatch(/^[0-9a-f]{32}$/)
    expect(parts[5]).toMatch(/^[0-9a-f]{128}$/)

    await expect(verifyPassword('correct horse battery staple', storedHash)).resolves.toBe(true)
  })

  it('rejects an incorrect password', async () => {
    await expect(verifyPassword('wrong password', storedHash)).resolves.toBe(false)
  })

  it('uses a different salt for every hash', async () => {
    const otherHash = await hashPassword('correct horse battery staple')

    expect(otherHash).not.toBe(storedHash)
    expect(otherHash.split(':')[4]).not.toBe(storedHash.split(':')[4])
    await expect(verifyPassword('correct horse battery staple', otherHash)).resolves.toBe(true)
  })

  it('returns false without throwing for malformed hashes', async () => {
    const invalidHashes = [
      '',
      'plain-text',
      'scrypt:32768:8:1:abcd',
      `scrypt:32768:8:1:${VALID_SALT_HEX}:`,
      `scrypt:32768:8:1::${VALID_HASH_HEX}`,
      `scrypt:32768:8:1:${'ab'.repeat(16)}:${'zz'.repeat(64)}`,
      `scrypt:32768:8:1:${'abc'}:${VALID_HASH_HEX}`,
      `scrypt:32768:8:1:${VALID_SALT_HEX}:${'cd'.repeat(31)}`,
      `scrypt:1073741824:8:1:${VALID_SALT_HEX}:${VALID_HASH_HEX}`,
      `scrypt:32769:8:1:${VALID_SALT_HEX}:${VALID_HASH_HEX}`,
      `scrypt:32768:64:1:${VALID_SALT_HEX}:${VALID_HASH_HEX}`,
      `scrypt:32768:8:32:${VALID_SALT_HEX}:${VALID_HASH_HEX}`,
      `bcrypt:32768:8:1:${VALID_SALT_HEX}:${VALID_HASH_HEX}`,
      `${VALID_STORED_HASH}:extra`,
      'null',
    ]

    for (const invalidHash of invalidHashes) {
      await expect(verifyPassword('correct horse battery staple', invalidHash)).resolves.toBe(false)
    }
  })
})

describe('LoginRateLimiter', () => {
  it('allows five failures and blocks the next attempt with a coherent retry time', () => {
    let now = 0
    const limiter = new LoginRateLimiter({ now: () => now })

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check('ip').allowed).toBe(true)
      limiter.recordFailure('ip')
    }

    const blocked = limiter.check('ip')
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBe(900)

    now = 1_000
    expect(limiter.check('ip').retryAfterSeconds).toBe(899)

    now = 899_000
    expect(limiter.check('ip').retryAfterSeconds).toBe(1)

    now = 900_000
    expect(limiter.check('ip')).toEqual({ allowed: true, retryAfterSeconds: 0 })
  })

  it('resets the counter after a successful login', () => {
    const limiter = new LoginRateLimiter({ now: () => 0 })

    for (let attempt = 0; attempt < 5; attempt += 1) {
      limiter.recordFailure('ip')
    }

    expect(limiter.check('ip').allowed).toBe(false)

    limiter.reset('ip')

    expect(limiter.check('ip')).toEqual({ allowed: true, retryAfterSeconds: 0 })
  })

  it('tracks keys independently', () => {
    const limiter = new LoginRateLimiter({ now: () => 0 })

    for (let attempt = 0; attempt < 5; attempt += 1) {
      limiter.recordFailure('ip-a')
    }

    expect(limiter.check('ip-a').allowed).toBe(false)
    expect(limiter.check('ip-b').allowed).toBe(true)
  })

  it('never keeps more entries than maxEntries', () => {
    let now = 0
    const limiter = new LoginRateLimiter({ maxEntries: 2, now: () => now })

    limiter.recordFailure('ip-a')
    now += 1
    limiter.recordFailure('ip-b')
    now += 1
    limiter.recordFailure('ip-c')

    expect(limiter.check('ip-a').allowed).toBe(true)
    expect(limiter.check('ip-b').allowed).toBe(true)
    expect(limiter.check('ip-c').allowed).toBe(true)

    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.recordFailure('ip-b')
    }

    expect(limiter.check('ip-b').allowed).toBe(false)
  })
})

describe('origin utilities', () => {
  it('accepts matching origins with and without a port', () => {
    expect(isAllowedOrigin('https://example.com', 'example.com')).toBe(true)
    expect(isAllowedOrigin('http://localhost:3000', 'localhost:3000')).toBe(true)
    expect(isAllowedOrigin('https://example.com:8443', 'example.com:8443')).toBe(true)
  })

  it('compares hosts without distinguishing case', () => {
    expect(isAllowedOrigin('HTTPS://EXAMPLE.COM', 'EXAMPLE.COM')).toBe(true)
    expect(isAllowedOrigin('https://Example.Com:8443', 'example.com:8443')).toBe(true)
  })

  it('rejects a missing, null or invalid origin', () => {
    expect(isAllowedOrigin(undefined, 'example.com')).toBe(false)
    expect(isAllowedOrigin(null, 'example.com')).toBe(false)
    expect(isAllowedOrigin('', 'example.com')).toBe(false)
    expect(isAllowedOrigin('null', 'example.com')).toBe(false)
    expect(isAllowedOrigin('not a url', 'example.com')).toBe(false)
  })

  it('rejects a different host', () => {
    expect(isAllowedOrigin('https://example.com', 'other.example.com')).toBe(false)
    expect(isAllowedOrigin('https://example.com:3000', 'example.com:4000')).toBe(false)
  })

  it('requires an origin check only for unsafe methods', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(requiresOriginCheck(method)).toBe(true)
    }

    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(requiresOriginCheck(method)).toBe(false)
    }

    expect(requiresOriginCheck('post')).toBe(true)
  })
})

describe('getAuthConfig', () => {
  it('returns valid configuration', () => {
    expect(
      getAuthConfig({
        ADMIN_PASSWORD_HASH: VALID_STORED_HASH,
        SESSION_SECRET: VALID_SESSION_SECRET,
      }),
    ).toEqual({
      passwordHash: VALID_STORED_HASH,
      sessionSecret: VALID_SESSION_SECRET,
      trustProxy: false,
    })
  })

  it('enables trustProxy only for the exact value "true"', () => {
    const baseEnv = {
      ADMIN_PASSWORD_HASH: VALID_STORED_HASH,
      SESSION_SECRET: VALID_SESSION_SECRET,
    }

    expect(getAuthConfig({ ...baseEnv, TRUST_PROXY: 'true' }).trustProxy).toBe(true)
    expect(getAuthConfig({ ...baseEnv, TRUST_PROXY: 'false' }).trustProxy).toBe(false)
    expect(getAuthConfig({ ...baseEnv, TRUST_PROXY: 'TRUE' }).trustProxy).toBe(false)
    expect(getAuthConfig(baseEnv).trustProxy).toBe(false)
  })

  it('throws when ADMIN_PASSWORD_HASH is missing or empty', () => {
    expect(() => getAuthConfig({ SESSION_SECRET: VALID_SESSION_SECRET })).toThrow(/ADMIN_PASSWORD_HASH/)
    expect(() => getAuthConfig({ ADMIN_PASSWORD_HASH: '', SESSION_SECRET: VALID_SESSION_SECRET })).toThrow(/ADMIN_PASSWORD_HASH/)
  })

  it('throws when ADMIN_PASSWORD_HASH has an invalid format', () => {
    const invalidHash = 'scrypt:invalid'
    const message = captureErrorMessage(() =>
      getAuthConfig({ ADMIN_PASSWORD_HASH: invalidHash, SESSION_SECRET: VALID_SESSION_SECRET }),
    )

    expect(message).toMatch(/ADMIN_PASSWORD_HASH/)
    expect(message).not.toContain(invalidHash)
  })

  it('throws when SESSION_SECRET is missing or empty', () => {
    expect(() => getAuthConfig({ ADMIN_PASSWORD_HASH: VALID_STORED_HASH })).toThrow(/SESSION_SECRET/)
    expect(() => getAuthConfig({ ADMIN_PASSWORD_HASH: VALID_STORED_HASH, SESSION_SECRET: '' })).toThrow(/SESSION_SECRET/)
  })

  it('throws when SESSION_SECRET is too short without leaking its value', () => {
    const shortSecret = 'leak-check-' + 'x'.repeat(20)

    expect(shortSecret).toHaveLength(31)

    const message = captureErrorMessage(() =>
      getAuthConfig({ ADMIN_PASSWORD_HASH: VALID_STORED_HASH, SESSION_SECRET: shortSecret }),
    )

    expect(message).toMatch(/SESSION_SECRET/)
    expect(message).not.toContain(shortSecret)
  })
})
