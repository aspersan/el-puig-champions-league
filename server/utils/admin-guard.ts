import path from 'node:path'
import {
  defineEventHandler,
  getRequestHeader,
  setResponseHeader,
  setResponseStatus,
  type H3Event,
} from 'h3'
import { isAllowedOrigin, requiresOriginCheck } from './origin'
import { isAdminAuthenticated } from './session'

const MAX_DECODE_PASSES = 3
const LOGIN_PATH = '/api/admin/login'

interface PathAnalysis {
  raw: string
  normalizedVersions: string[]
  decodedVersions: string[]
  suspicious: boolean
}

function getPathname(event: H3Event): string {
  const path = event.path
  const queryIndex = path.indexOf('?')

  return queryIndex === -1 ? path : path.slice(0, queryIndex)
}

function normalizePathname(pathname: string): string {
  const withForwardSlashes = pathname.replace(/\\/g, '/')

  return path.posix.normalize(withForwardSlashes).toLowerCase()
}

function analyzePathname(pathname: string): PathAnalysis {
  const normalizedVersions = [normalizePathname(pathname)]
  const decodedVersions: string[] = []
  let current = pathname
  let stable = false

  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    let decoded: string

    try {
      decoded = decodeURIComponent(current)
    } catch {
      return {
        raw: pathname,
        normalizedVersions,
        decodedVersions,
        suspicious: true,
      }
    }

    decodedVersions.push(decoded)
    normalizedVersions.push(normalizePathname(decoded))

    if (decoded === current) {
      stable = true
      break
    }

    current = decoded
  }

  let suspicious = false

  // More encoding layers remain after the allowed passes: fail closed.
  if (!stable) {
    try {
      suspicious = decodeURIComponent(current) !== current
    } catch {
      suspicious = true
    }
  }

  return {
    raw: pathname,
    normalizedVersions,
    decodedVersions,
    suspicious,
  }
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/api/admin' || pathname.startsWith('/api/admin/')
}

function jsonError(event: H3Event, statusCode: number, error: string) {
  setResponseStatus(event, statusCode)
  return { error }
}

export const adminGuard = defineEventHandler(async (event) => {
  const pathname = getPathname(event)
  const analysis = analyzePathname(pathname)
  const isAdminRequest = analysis.suspicious
    || isAdminPath(analysis.raw)
    || analysis.normalizedVersions.some(isAdminPath)
  const isLoginRequest = !analysis.suspicious
    && analysis.raw === LOGIN_PATH
    && analysis.decodedVersions.every((version) => version === LOGIN_PATH)

  if (isAdminRequest) {
    setResponseHeader(event, 'cache-control', 'no-store')
  }

  const isApiRequest = analysis.suspicious
    || analysis.raw.startsWith('/api/')
    || analysis.normalizedVersions.some((version) => version.startsWith('/api/'))

  if (requiresOriginCheck(event.method) && isApiRequest) {
    const origin = getRequestHeader(event, 'origin')
    const host = getRequestHeader(event, 'host')

    if (!isAllowedOrigin(origin, host)) {
      return jsonError(event, 403, 'forbidden_origin')
    }
  }

  if (isAdminRequest && !isLoginRequest) {
    if (!(await isAdminAuthenticated(event))) {
      return jsonError(event, 401, 'unauthorized')
    }
  }
})
