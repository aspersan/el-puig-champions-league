import { defineEventHandler, readBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { z } from 'zod'
import { getAuthConfig, type AuthConfig } from '../../utils/auth-config'
import { getClientIp } from '../../utils/client-ip'
import { verifyPassword } from '../../utils/password'
import { getLoginRateLimiter } from '../../utils/rate-limit'
import { startAdminSession } from '../../utils/session'

const loginSchema = z.object({
  password: z.string().min(1).max(200),
})

function jsonResponse(event: H3Event, statusCode: number, body: Record<string, unknown>) {
  setResponseStatus(event, statusCode)
  return body
}

export default defineEventHandler(async (event) => {
  let body: unknown

  try {
    body = await readBody(event)
  } catch {
    return jsonResponse(event, 400, { error: 'invalid_request' })
  }

  const parsed = loginSchema.safeParse(body)

  if (!parsed.success) {
    return jsonResponse(event, 400, { error: 'invalid_request' })
  }

  let config: AuthConfig

  try {
    config = getAuthConfig()
  } catch {
    console.error('Admin login is unavailable because the authentication configuration is invalid.')
    return jsonResponse(event, 500, { error: 'server_misconfigured' })
  }

  const clientIp = getClientIp(event, config.trustProxy)
  const limiter = getLoginRateLimiter()
  const limit = limiter.check(clientIp)

  if (!limit.allowed) {
    setResponseHeader(event, 'retry-after', limit.retryAfterSeconds)
    return jsonResponse(event, 429, { error: 'too_many_attempts' })
  }

  // Reserve the attempt synchronously before the password check so a burst of
  // parallel requests cannot exceed the limit.
  limiter.recordFailure(clientIp)

  const passwordMatches = await verifyPassword(parsed.data.password, config.passwordHash)

  if (!passwordMatches) {
    return jsonResponse(event, 401, { error: 'invalid_credentials' })
  }

  limiter.reset(clientIp)
  await startAdminSession(event)

  return { ok: true }
})
