import { getRequestHeader, readRawBody, setResponseStatus, type H3Event } from 'h3'
import { MAX_TEAM_IMPORT_CSV_BYTES, TEAM_IMPORT_ERROR_MESSAGES } from '../../shared/team-import'
import { getDatabase } from '../database'
import { applyTeamImport, previewTeamImport, TeamImportWriteError } from '../services/team-import'
import { teamImportBodySchema } from '../validation/team-import'
import { parsePositiveId } from './http-errors'

const MAX_JSON_BYTES = 2 * 1024 * 1024
const STATUS = {
  invalid_id: 400,
  invalid_request: 400,
  not_found: 404,
  import_too_large: 413,
  import_validation_failed: 422,
  invalid_encoding: 422,
  duplicate_name: 409,
  import_busy: 503,
  import_failed: 500,
} as const

function failure(event: H3Event, error: keyof typeof STATUS) {
  setResponseStatus(event, STATUS[error])
  return { error, message: TEAM_IMPORT_ERROR_MESSAGES[error] }
}

export async function handleTeamImport(event: H3Event, mode: 'preview' | 'apply') {
  const parsedId = parsePositiveId(event)
  if (!parsedId.ok) return failure(event, 'invalid_id')

  const contentType = getRequestHeader(event, 'content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  const contentLength = getRequestHeader(event, 'content-length') ?? ''
  // Only accept requests with a known size before H3 buffers the body.
  if (contentType !== 'application/json' || !/^\d+$/.test(contentLength)) {
    return failure(event, 'invalid_request')
  }
  if (Number(contentLength) > MAX_JSON_BYTES) return failure(event, 'import_too_large')

  let body: unknown
  try {
    const raw = await readRawBody(event, false)
    if (!raw) return failure(event, 'invalid_request')
    if (raw.length > MAX_JSON_BYTES) return failure(event, 'import_too_large')
    body = JSON.parse(raw.toString('utf8'))
  } catch {
    return failure(event, 'invalid_request')
  }

  const parsed = teamImportBodySchema.safeParse(body)
  if (!parsed.success) return failure(event, 'invalid_request')
  const { csv, firstWordOnly } = parsed.data
  if (Buffer.byteLength(csv, 'utf8') > MAX_TEAM_IMPORT_CSV_BYTES) {
    return failure(event, 'import_too_large')
  }

  try {
    const db = getDatabase()
    if (mode === 'preview') {
      return previewTeamImport(db, parsedId.id, csv, firstWordOnly) ?? failure(event, 'not_found')
    }

    const outcome = applyTeamImport(db, parsedId.id, csv, firstWordOnly)
    if (outcome.status !== 'applied') return failure(event, outcome.status)
    setResponseStatus(event, 201)
    return outcome.result
  } catch (error) {
    // Exceptions may contain SQL parameters. Return only fixed errors and do not forward them to Nitro.
    if (error instanceof TeamImportWriteError) return failure(event, error.code)
    if (error instanceof Error && 'code' in error &&
        typeof error.code === 'string' && /^SQLITE_(BUSY|LOCKED)(_|$)/.test(error.code)) {
      return failure(event, 'import_busy')
    }
    return failure(event, 'import_failed')
  }
}
