import {
  getQuery,
  getRouterParam,
  readBody,
  setResponseStatus,
  type H3Event,
} from 'h3'
import type { ZodError, ZodType } from 'zod'

const POSITIVE_ID_PATTERN = /^[1-9]\d*$/
const MAX_UNKNOWN_KEY_PATH_LENGTH = 64

export interface ApiIssue {
  path: string
  code: string
  message: string
}

export interface ApiErrorBody {
  error: string
  issues?: ApiIssue[]
}

export interface ParsedId {
  ok: true
  id: number
}

export interface InvalidId {
  ok: false
  response: ApiErrorBody
}

export type IdResult = ParsedId | InvalidId

export interface ParsedBody<T> {
  ok: true
  data: T
}

export interface InvalidBody {
  ok: false
  response: ApiErrorBody
}

export type BodyResult<T> = ParsedBody<T> | InvalidBody

export interface ParsedQuery<T> {
  ok: true
  data: T
}

export interface InvalidQuery {
  ok: false
  response: ApiErrorBody
}

export type QueryResult<T> = ParsedQuery<T> | InvalidQuery

function formatPath(path: readonly PropertyKey[]): string {
  return path.map((segment) => String(segment)).join('.')
}

function truncateUnknownKey(key: string): string {
  if (key.length <= MAX_UNKNOWN_KEY_PATH_LENGTH) {
    return key
  }

  let truncated = key.slice(0, MAX_UNKNOWN_KEY_PATH_LENGTH)
  const lastCharacterCode = truncated.charCodeAt(truncated.length - 1)

  // Do not leave a dangling high surrogate when the cut lands inside a pair.
  if (lastCharacterCode >= 0xd800 && lastCharacterCode <= 0xdbff) {
    truncated = truncated.slice(0, -1)
  }

  return truncated
}

export function jsonError(
  event: H3Event,
  statusCode: number,
  error: string,
  issues?: ApiIssue[],
): ApiErrorBody {
  setResponseStatus(event, statusCode)

  return issues === undefined ? { error } : { error, issues }
}

export function toApiIssues(error: ZodError): ApiIssue[] {
  const issues: ApiIssue[] = []

  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        const safeKey = truncateUnknownKey(key)

        issues.push({
          path: formatPath([...issue.path, safeKey]),
          code: issue.code,
          message: `Unrecognized key: "${safeKey}"`,
        })
      }

      continue
    }

    issues.push({
      path: formatPath(issue.path),
      code: issue.code ?? 'unknown',
      message: issue.message,
    })
  }

  return issues
}

export function parsePositiveId(event: H3Event, name = 'id'): IdResult {
  const rawId = getRouterParam(event, name)

  if (rawId === undefined || !POSITIVE_ID_PATTERN.test(rawId)) {
    return {
      ok: false,
      response: jsonError(event, 400, 'invalid_id'),
    }
  }

  const id = Number(rawId)

  if (!Number.isSafeInteger(id)) {
    return {
      ok: false,
      response: jsonError(event, 400, 'invalid_id'),
    }
  }

  return { ok: true, id }
}

export async function parseJsonBody<T>(
  event: H3Event,
  schema: ZodType<T>,
): Promise<BodyResult<T>> {
  let body: unknown

  try {
    body = await readBody(event)
  } catch {
    return {
      ok: false,
      response: jsonError(event, 400, 'invalid_request', [
        {
          path: '',
          code: 'invalid_json',
          message: 'Request body must be valid JSON',
        },
      ]),
    }
  }

  const parsed = schema.safeParse(body)

  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(
        event,
        400,
        'invalid_request',
        toApiIssues(parsed.error),
      ),
    }
  }

  return { ok: true, data: parsed.data }
}

export function parseQuery<T>(
  event: H3Event,
  schema: ZodType<T>,
): QueryResult<T> {
  const parsed = schema.safeParse(getQuery(event))

  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(
        event,
        400,
        'invalid_request',
        toApiIssues(parsed.error),
      ),
    }
  }

  return { ok: true, data: parsed.data }
}
