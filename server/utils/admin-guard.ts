import {
  defineEventHandler,
  getRequestHeader,
  setResponseHeader,
  setResponseStatus,
  type H3Event,
} from 'h3'
import { isAllowedOrigin, requiresOriginCheck } from './origin'
import { isAdminAuthenticated } from './session'

function getPathname(event: H3Event): string {
  const path = event.path
  const queryIndex = path.indexOf('?')

  return queryIndex === -1 ? path : path.slice(0, queryIndex)
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/api/admin' || pathname.startsWith('/api/admin/')
}

function isLoginPath(pathname: string): boolean {
  return pathname === '/api/admin/login'
}

function jsonError(event: H3Event, statusCode: number, error: string) {
  setResponseStatus(event, statusCode)
  return { error }
}

export const adminGuard = defineEventHandler(async (event) => {
  const pathname = getPathname(event)

  if (isAdminPath(pathname)) {
    setResponseHeader(event, 'cache-control', 'no-store')
  }

  if (requiresOriginCheck(event.method) && pathname.startsWith('/api/')) {
    const origin = getRequestHeader(event, 'origin')
    const host = getRequestHeader(event, 'host')

    if (!isAllowedOrigin(origin, host)) {
      return jsonError(event, 403, 'forbidden_origin')
    }
  }

  if (isAdminPath(pathname) && !isLoginPath(pathname)) {
    if (!(await isAdminAuthenticated(event))) {
      return jsonError(event, 401, 'unauthorized')
    }
  }
})
