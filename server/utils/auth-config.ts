import { isSupportedPasswordHash } from './password'

const MIN_SESSION_SECRET_LENGTH = 32

export interface AuthConfig {
  passwordHash: string
  sessionSecret: string
  trustProxy: boolean
}

export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const passwordHash = env.ADMIN_PASSWORD_HASH?.trim()

  if (!passwordHash) {
    throw new Error('ADMIN_PASSWORD_HASH is required. Generate it with "npm run auth:hash" and add it to .env.')
  }

  if (!isSupportedPasswordHash(passwordHash)) {
    throw new Error('ADMIN_PASSWORD_HASH is invalid. Generate a new one with "npm run auth:hash".')
  }

  const sessionSecret = env.SESSION_SECRET

  if (!sessionSecret) {
    throw new Error('SESSION_SECRET is required. Generate it with "npm run auth:secret" and add it to .env.')
  }

  if (sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters long. `
      + 'Generate a new one with "npm run auth:secret".',
    )
  }

  return {
    passwordHash,
    sessionSecret,
    trustProxy: env.TRUST_PROXY === 'true',
  }
}
