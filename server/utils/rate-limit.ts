export interface LoginRateLimiterOptions {
  maxAttempts?: number
  windowMs?: number
  maxEntries?: number
  now?: () => number
}

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds: number
}

interface RateLimitEntry {
  failures: number
  windowStart: number
}

const DEFAULT_MAX_ATTEMPTS = 5
const DEFAULT_WINDOW_MS = 15 * 60 * 1000
const DEFAULT_MAX_ENTRIES = 10000

export const LOGIN_MAX_ATTEMPTS = 20
export const LOGIN_WINDOW_MS = 5 * 60 * 1000

export class LoginRateLimiter {
  private readonly maxAttempts: number
  private readonly windowMs: number
  private readonly maxEntries: number
  private readonly now: () => number
  private readonly entries = new Map<string, RateLimitEntry>()

  constructor(options: LoginRateLimiterOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
    this.now = options.now ?? Date.now

    if (!Number.isInteger(this.maxAttempts) || this.maxAttempts < 1) {
      throw new Error('maxAttempts must be a positive integer')
    }

    if (!Number.isFinite(this.windowMs) || this.windowMs <= 0) {
      throw new Error('windowMs must be a positive number')
    }

    if (!Number.isInteger(this.maxEntries) || this.maxEntries < 1) {
      throw new Error('maxEntries must be a positive integer')
    }
  }

  check(key: string): RateLimitResult {
    const now = this.now()
    this.purgeExpired(now)

    const entry = this.entries.get(key)

    if (entry === undefined || entry.failures < this.maxAttempts) {
      return { allowed: true, retryAfterSeconds: 0 }
    }

    const remainingMs = entry.windowStart + this.windowMs - now

    if (remainingMs <= 0) {
      this.entries.delete(key)
      return { allowed: true, retryAfterSeconds: 0 }
    }

    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(remainingMs / 1000),
    }
  }

  recordFailure(key: string): void {
    const now = this.now()
    this.purgeExpired(now)

    const entry = this.entries.get(key)

    if (entry !== undefined) {
      entry.failures = Math.min(entry.failures + 1, this.maxAttempts)
      return
    }

    if (this.entries.size >= this.maxEntries) {
      this.evictOldest()
    }

    this.entries.set(key, {
      failures: 1,
      windowStart: now,
    })
  }

  reset(key: string): void {
    this.entries.delete(key)
  }

  private purgeExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.windowStart + this.windowMs <= now) {
        this.entries.delete(key)
      }
    }
  }

  private evictOldest(): void {
    let oldestKey: string | undefined
    let oldestWindowStart = Number.POSITIVE_INFINITY

    for (const [key, entry] of this.entries) {
      if (entry.windowStart < oldestWindowStart) {
        oldestKey = key
        oldestWindowStart = entry.windowStart
      }
    }

    if (oldestKey !== undefined) {
      this.entries.delete(oldestKey)
    }
  }
}

let loginRateLimiter: LoginRateLimiter | undefined

export function getLoginRateLimiter(): LoginRateLimiter {
  if (loginRateLimiter === undefined) {
    loginRateLimiter = new LoginRateLimiter({
      maxAttempts: LOGIN_MAX_ATTEMPTS,
      windowMs: LOGIN_WINDOW_MS,
    })
  }

  return loginRateLimiter
}

export function resetLoginRateLimiterForTests(): void {
  loginRateLimiter = undefined
}
