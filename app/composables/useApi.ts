import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'

type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorBody; status: number | null }

function isApiIssue(issue: unknown): issue is ApiIssue {
  return typeof issue === 'object' && issue !== null
    && 'path' in issue && typeof issue.path === 'string'
    && 'code' in issue && typeof issue.code === 'string'
    && 'message' in issue && typeof issue.message === 'string'
}

function apiError(cause: unknown): ApiResult<never> {
  if (typeof cause !== 'object' || cause === null) {
    return { ok: false, error: { error: 'request_failed' }, status: null }
  }

  const status = 'statusCode' in cause && typeof cause.statusCode === 'number' ? cause.statusCode : null
  const data = 'data' in cause ? cause.data : undefined
  if (typeof data !== 'object' || data === null || !('error' in data) || typeof data.error !== 'string') {
    return { ok: false, error: { error: 'request_failed' }, status }
  }

  const error: ApiErrorBody = { error: data.error }
  if ('issues' in data && Array.isArray(data.issues)) {
    error.issues = data.issues.filter(isApiIssue).map(({ path, code, message }) => ({ path, code, message }))
  }

  return { ok: false, error, status }
}

export function useApi() {
  return async function request<T>(path: string, options?: Parameters<typeof $fetch>[1]): Promise<ApiResult<T>> {
    try {
      return { ok: true, data: await $fetch<T>(path, options) }
    } catch (cause) {
      return apiError(cause)
    }
  }
}
