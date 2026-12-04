import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, createRouter, toNodeListener } from 'h3'
import loginHandler from '../server/api/admin/login.post'
import logoutHandler from '../server/api/admin/logout.post'
import sessionHandler from '../server/api/admin/session.get'
import { adminGuard } from '../server/utils/admin-guard'
import { hashPassword } from '../server/utils/password'
import { LOGIN_MAX_ATTEMPTS, resetLoginRateLimiterForTests } from '../server/utils/rate-limit'

const TEST_PASSWORD = 'correct horse battery staple'
const TEST_SESSION_SECRET = 'a'.repeat(64)
const SESSION_COOKIE_NAME = 'puig_admin_session'
const SESSION_MAX_AGE_SECONDS = 43_200

const originalEnv = {
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
  SESSION_SECRET: process.env.SESSION_SECRET,
  TRUST_PROXY: process.env.TRUST_PROXY,
  NODE_ENV: process.env.NODE_ENV,
}

let passwordHash = ''
let server: Server
let baseUrl = ''

interface RequestOptions {
  method?: string
  body?: string
  cookie?: string
  origin?: string | null
  headers?: Record<string, string>
  contentType?: string | null
}

function restoreOriginalEnv(): void {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers }

  if (options.origin !== null) {
    headers.origin = options.origin ?? baseUrl
  }

  if (options.body !== undefined && options.contentType !== null) {
    headers['content-type'] = options.contentType ?? 'application/json'
  }

  if (options.cookie !== undefined) {
    headers.cookie = options.cookie
  }

  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body,
    redirect: 'manual',
  })
}

interface RawRequestOptions {
  method?: string
  body?: string
  headers?: Record<string, string>
}

interface RawResponse {
  status: number
  headers: IncomingHttpHeaders
  body: string
}

// fetch normalizes dot segments before sending, so guard tests need to send
// the path exactly as written.
function rawRequest(path: string, options: RawRequestOptions = {}): Promise<RawResponse> {
  const { port } = new URL(baseUrl)

  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: Number(port),
        path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (response) => {
        let body = ''

        response.setEncoding('utf8')
        response.on('data', (chunk: string) => {
          body += chunk
        })
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body,
          })
        })
      },
    )

    req.on('error', reject)

    if (options.body !== undefined) {
      req.write(options.body)
    }

    req.end()
  })
}

function login(password: string, options: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<Response> {
  return request('/api/admin/login', {
    ...options,
    method: 'POST',
    body: JSON.stringify({ password }),
  })
}

function getSessionSetCookie(response: Response): string {
  const sessionCookie = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`))

  if (sessionCookie === undefined) {
    throw new Error('The session cookie was not set')
  }

  return sessionCookie
}

function getSessionCookiePair(response: Response): string {
  const [pair] = getSessionSetCookie(response).split(';')

  if (pair === undefined) {
    throw new Error('The session cookie has an invalid format')
  }

  return pair
}

async function loginSuccessfully(): Promise<string> {
  const response = await login(TEST_PASSWORD)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })

  return getSessionCookiePair(response)
}

function tamperCookie(cookiePair: string): string {
  const separatorIndex = cookiePair.indexOf('=')

  if (separatorIndex === -1) {
    throw new Error('The session cookie has an invalid format')
  }

  const name = cookiePair.slice(0, separatorIndex)
  const value = cookiePair.slice(separatorIndex + 1)
  const lastCharacter = value.at(-1)
  const replacement = lastCharacter === 'a' ? 'b' : 'a'

  return `${name}=${value.slice(0, -1)}${replacement}`
}

beforeAll(async () => {
  passwordHash = await hashPassword(TEST_PASSWORD)

  const app = createApp()
  const router = createRouter()

  router.post('/api/admin/login', loginHandler)
  router.post('/api/admin/logout', logoutHandler)
  router.get('/api/admin/session', sessionHandler)

  app.use(adminGuard)
  app.use(router.handler)

  server = createServer(toNodeListener(app))

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })

  const address = server.address()

  if (address === null || typeof address === 'string') {
    throw new Error('The test server did not expose a TCP port')
  }

  baseUrl = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve())
  })

  restoreOriginalEnv()
  resetLoginRateLimiterForTests()
})

beforeEach(() => {
  process.env.ADMIN_PASSWORD_HASH = passwordHash
  process.env.SESSION_SECRET = TEST_SESSION_SECRET
  process.env.TRUST_PROXY = 'false'
  process.env.NODE_ENV = 'test'
  resetLoginRateLimiterForTests()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('admin login', () => {
  it('starts a session with a hardened cookie', async () => {
    const response = await login(TEST_PASSWORD)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(response.headers.get('cache-control')).toBe('no-store')

    const setCookie = getSessionSetCookie(response)
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE_NAME}=`))
    expect(setCookie).toMatch(/;\s*HttpOnly/i)
    expect(setCookie).toMatch(/;\s*SameSite=Lax/i)
    expect(setCookie).toMatch(/;\s*Path=\//i)
    expect(setCookie).toMatch(new RegExp(`;\\s*Max-Age=${SESSION_MAX_AGE_SECONDS}`, 'i'))
    expect(setCookie).not.toMatch(/;\s*Secure/i)
  })

  it('marks the cookie as Secure in production', async () => {
    process.env.NODE_ENV = 'production'

    const response = await login(TEST_PASSWORD)

    expect(response.status).toBe(200)
    expect(getSessionSetCookie(response)).toMatch(/;\s*Secure/i)
  })

  it('rejects an incorrect password without setting a cookie', async () => {
    const response = await login('wrong password')

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'invalid_credentials' })
    expect(response.headers.getSetCookie()).toHaveLength(0)
  })

  it('rejects absent, malformed or oversized request bodies', async () => {
    const absent = await request('/api/admin/login', { method: 'POST' })
    expect(absent.status).toBe(400)
    expect(await absent.json()).toEqual({ error: 'invalid_request' })

    const malformed = await request('/api/admin/login', {
      method: 'POST',
      body: '{',
    })
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toEqual({ error: 'invalid_request' })

    const missingPassword = await request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({}),
    })
    expect(missingPassword.status).toBe(400)
    expect(await missingPassword.json()).toEqual({ error: 'invalid_request' })

    const wrongType = await request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: 123 }),
    })
    expect(wrongType.status).toBe(400)
    expect(await wrongType.json()).toEqual({ error: 'invalid_request' })

    const tooLong = await request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: 'x'.repeat(201) }),
    })
    expect(tooLong.status).toBe(400)
    expect(await tooLong.json()).toEqual({ error: 'invalid_request' })
  })
})

describe('admin session', () => {
  it('protects the session route and accepts only a valid cookie', async () => {
    const anonymous = await request('/api/admin/session')

    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toEqual({ error: 'unauthorized' })
    expect(anonymous.headers.get('cache-control')).toBe('no-store')
    expect(anonymous.headers.getSetCookie()).toHaveLength(0)

    const cookie = await loginSuccessfully()

    const authenticated = await request('/api/admin/session', { cookie })
    expect(authenticated.status).toBe(200)
    expect(await authenticated.json()).toEqual({ authenticated: true })

    const garbage = await request('/api/admin/session', {
      cookie: `${SESSION_COOKIE_NAME}=garbage`,
    })
    expect(garbage.status).toBe(401)
    expect(await garbage.json()).toEqual({ error: 'unauthorized' })
    expect(garbage.headers.getSetCookie()).toHaveLength(0)

    const tampered = await request('/api/admin/session', {
      cookie: tamperCookie(cookie),
    })
    expect(tampered.status).toBe(401)
    expect(await tampered.json()).toEqual({ error: 'unauthorized' })
    expect(tampered.headers.getSetCookie()).toHaveLength(0)
  })

  it('rejects an expired session cookie', async () => {
    const cookie = await loginSuccessfully()
    const now = Date.now()

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now + SESSION_MAX_AGE_SECONDS * 1000 + 1000))

    try {
      const response = await request('/api/admin/session', { cookie })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
      expect(response.headers.getSetCookie()).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not allow bypassing the guard with path variants', async () => {
    const unsafeVariants = ['/api/admin/login/', '/api/admin//login']

    for (const path of unsafeVariants) {
      const response = await request(path, {
        method: 'POST',
        body: JSON.stringify({ password: TEST_PASSWORD }),
      })

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
    }

    const safeVariants = [
      '/api/admin',
      '/api/admin/session/',
      '/api/admin//session',
      '/api/admin/session/extra',
    ]

    for (const path of safeVariants) {
      const response = await request(path)

      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
    }
  })

  it('rejects encoded, traversal and case-variant admin paths', async () => {
    const unsafePaths = [
      '/api/%61dmin/session',
      '/api/admin%2Fsession',
      '/api/./admin/session',
      '/api/foo/../admin/session',
      '/api/admin/%2e%2e/admin/session',
      '/API/ADMIN/session',
      '/api/admin/session%00',
      '/api/admin/login%2F',
      '/api/%2561dmin/session',
      '/api/%252561dmin/session',
      '/api/admin\\session',
      '/api%5Cadmin/session',
      '/api/admin/%2561dmin/../session',
    ]

    for (const path of unsafePaths) {
      const response = await rawRequest(path)

      expect([401, 403, 404]).toContain(response.status)
      expect(response.status).not.toBe(200)
      expect(response.body).not.toContain('authenticated')
    }

    const loginVariant = await rawRequest('/api/admin/login%2F', {
      method: 'POST',
      headers: {
        origin: baseUrl,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password: TEST_PASSWORD }),
    })

    expect([401, 403, 404]).toContain(loginVariant.status)
    expect(loginVariant.status).not.toBe(200)
  })

  it('keeps legitimate admin session and login routes working', async () => {
    const cookie = await loginSuccessfully()

    const session = await rawRequest('/api/admin/session', {
      headers: { cookie },
    })

    expect(session.status).toBe(200)
    expect(JSON.parse(session.body)).toEqual({ authenticated: true })

    const loginResponse = await rawRequest('/api/admin/login', {
      method: 'POST',
      headers: {
        origin: baseUrl,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password: TEST_PASSWORD }),
    })

    expect(loginResponse.status).toBe(200)
    expect(JSON.parse(loginResponse.body)).toEqual({ ok: true })
    expect(loginResponse.headers['set-cookie']).toBeDefined()
  })

  it('sets Cache-Control no-store on admin responses', async () => {
    const loginResponse = await login(TEST_PASSWORD)
    expect(loginResponse.status).toBe(200)
    expect(loginResponse.headers.get('cache-control')).toBe('no-store')

    const unauthorized = await request('/api/admin/session')
    expect(unauthorized.status).toBe(401)
    expect(unauthorized.headers.get('cache-control')).toBe('no-store')

    const forbidden = await login(TEST_PASSWORD, { origin: 'https://evil.example' })
    expect(forbidden.status).toBe(403)
    expect(forbidden.headers.get('cache-control')).toBe('no-store')
  })
})

describe('login rate limiting', () => {
  it('blocks the next attempt after the limit even when the password is correct', async () => {
    for (let attempt = 0; attempt < LOGIN_MAX_ATTEMPTS; attempt += 1) {
      const response = await login('wrong password')
      expect(response.status).toBe(401)
    }

    const blocked = await login(TEST_PASSWORD)
    const retryAfter = blocked.headers.get('retry-after')

    expect(blocked.status).toBe(429)
    expect(retryAfter).not.toBeNull()
    expect(Number(retryAfter)).toBeGreaterThan(0)
    expect(Number(retryAfter)).toBeLessThanOrEqual(5 * 60)
    expect(await blocked.json()).toEqual({ error: 'too_many_attempts' })
    expect(blocked.headers.getSetCookie()).toHaveLength(0)
  }, 20_000)

  it('allows exactly the limit in a parallel burst of twice the limit', async () => {
    const responses = await Promise.all(
      Array.from({ length: LOGIN_MAX_ATTEMPTS * 2 }, () => login('wrong password')),
    )
    const statuses = responses.map((response) => response.status)

    expect(statuses.filter((status) => status === 401)).toHaveLength(LOGIN_MAX_ATTEMPTS)
    expect(statuses.filter((status) => status === 429)).toHaveLength(LOGIN_MAX_ATTEMPTS)

    for (const response of responses) {
      if (response.status === 429) {
        expect(response.headers.get('retry-after')).not.toBeNull()
        expect(await response.json()).toEqual({ error: 'too_many_attempts' })
      } else {
        expect(await response.json()).toEqual({ error: 'invalid_credentials' })
      }
    }
  }, 20_000)

  it('resets the failure counter after a successful login', async () => {
    for (let attempt = 0; attempt < LOGIN_MAX_ATTEMPTS - 1; attempt += 1) {
      const response = await login('wrong password')
      expect(response.status).toBe(401)
    }

    const success = await login(TEST_PASSWORD)
    expect(success.status).toBe(200)
    expect(await success.json()).toEqual({ ok: true })

    for (let attempt = 0; attempt < LOGIN_MAX_ATTEMPTS - 1; attempt += 1) {
      const response = await login('wrong password')
      expect(response.status).toBe(401)
    }
  }, 20_000)

  it('ignores X-Forwarded-For when trustProxy is false', async () => {
    process.env.TRUST_PROXY = 'false'

    for (let attempt = 0; attempt < LOGIN_MAX_ATTEMPTS; attempt += 1) {
      const response = await login('wrong password', {
        headers: { 'x-forwarded-for': `203.0.113.${attempt + 1}` },
      })
      expect(response.status).toBe(401)
    }

    const blocked = await login(TEST_PASSWORD, {
      headers: { 'x-forwarded-for': '203.0.113.99' },
    })

    expect(blocked.status).toBe(429)
  }, 20_000)

  it('keeps independent counters per X-Forwarded-For when trustProxy is true', async () => {
    process.env.TRUST_PROXY = 'true'

    for (let attempt = 0; attempt < LOGIN_MAX_ATTEMPTS; attempt += 1) {
      const response = await login('wrong password', {
        headers: { 'x-forwarded-for': '198.51.100.10' },
      })
      expect(response.status).toBe(401)
    }

    const blocked = await login(TEST_PASSWORD, {
      headers: { 'x-forwarded-for': '198.51.100.10' },
    })
    expect(blocked.status).toBe(429)

    const otherIp = await login(TEST_PASSWORD, {
      headers: { 'x-forwarded-for': '198.51.100.11' },
    })
    expect(otherIp.status).toBe(200)
    expect(await otherIp.json()).toEqual({ ok: true })
  }, 20_000)
})

describe('origin checks', () => {
  it('rejects unsafe requests without a matching Origin', async () => {
    const noOrigin = await login(TEST_PASSWORD, { origin: null })
    expect(noOrigin.status).toBe(403)
    expect(await noOrigin.json()).toEqual({ error: 'forbidden_origin' })

    const foreignOrigin = await login(TEST_PASSWORD, { origin: 'https://evil.example' })
    expect(foreignOrigin.status).toBe(403)
    expect(await foreignOrigin.json()).toEqual({ error: 'forbidden_origin' })

    const cookie = await loginSuccessfully()
    const getWithoutOrigin = await request('/api/admin/session', {
      cookie,
      origin: null,
    })

    expect(getWithoutOrigin.status).toBe(200)
    expect(await getWithoutOrigin.json()).toEqual({ authenticated: true })
  })
})

describe('misconfiguration and logout', () => {
  it('reports a missing password hash without leaking secrets', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    delete process.env.ADMIN_PASSWORD_HASH

    const response = await login(TEST_PASSWORD)
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(JSON.parse(text)).toEqual({ error: 'server_misconfigured' })
    expect(text).not.toContain(passwordHash)
    expect(text).not.toContain(TEST_SESSION_SECRET)

    const logged = errorSpy.mock.calls.flat().map((value) => String(value)).join(' ')
    expect(errorSpy).toHaveBeenCalled()
    expect(logged).not.toContain(passwordHash)
    expect(logged).not.toContain(TEST_SESSION_SECRET)
  })

  it('reports a missing session secret without leaking secrets', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    delete process.env.SESSION_SECRET

    const response = await login(TEST_PASSWORD)
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(JSON.parse(text)).toEqual({ error: 'server_misconfigured' })
    expect(text).not.toContain(passwordHash)
    expect(text).not.toContain(TEST_SESSION_SECRET)

    const logged = errorSpy.mock.calls.flat().map((value) => String(value)).join(' ')
    expect(errorSpy).toHaveBeenCalled()
    expect(logged).not.toContain(passwordHash)
    expect(logged).not.toContain(TEST_SESSION_SECRET)
  })

  it('logs out by expiring the session cookie', async () => {
    const cookie = await loginSuccessfully()

    const response = await request('/api/admin/logout', {
      method: 'POST',
      cookie,
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(response.headers.get('cache-control')).toBe('no-store')

    const setCookie = getSessionSetCookie(response)
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE_NAME}=;`))
    expect(setCookie).toMatch(/;\s*Max-Age=0/i)
  })
})
