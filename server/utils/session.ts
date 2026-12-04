import { getCookie, unsealSession, useSession, type H3Event } from 'h3'
import { getAuthConfig } from './auth-config'

const SESSION_COOKIE_NAME = 'puig_admin_session'
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60

type AdminSessionData = Record<string, unknown> & {
  authenticated?: boolean
}

function buildSessionConfig(cookieMaxAge = SESSION_MAX_AGE_SECONDS) {
  const { sessionSecret } = getAuthConfig()

  return {
    password: sessionSecret,
    name: SESSION_COOKIE_NAME,
    maxAge: SESSION_MAX_AGE_SECONDS,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
      maxAge: cookieMaxAge,
    },
  }
}

export async function startAdminSession(event: H3Event): Promise<void> {
  const session = await useSession<AdminSessionData>(event, buildSessionConfig())
  await session.update({ authenticated: true })
}

export async function clearAdminSession(event: H3Event): Promise<void> {
  const session = await useSession<AdminSessionData>(event, buildSessionConfig(0))
  await session.clear()
}

export async function isAdminAuthenticated(event: H3Event): Promise<boolean> {
  const sealedSession = getCookie(event, SESSION_COOKIE_NAME)

  if (!sealedSession) {
    return false
  }

  try {
    const session = await unsealSession(event, buildSessionConfig(), sealedSession)
    return session.data?.authenticated === true
  } catch {
    return false
  }
}
