import {
  defineEventHandler,
  getRequestHeader,
  getRouterParam,
  setResponseHeader,
  setResponseStatus,
} from 'h3'
import { getDatabase } from '../../../../database'
import { getTeamCrest } from '../../../../services/team-crests'
import { jsonError, parsePositiveId } from '../../../../utils/http-errors'
import { parseCrestFileName } from '../../../../utils/team-crest'

const CREST_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const CREST_CONTENT_SECURITY_POLICY = "default-src 'none'; sandbox"

function normalizeEntityTag(value: string): string {
  const trimmed = value.trim()

  return trimmed.startsWith('W/') ? trimmed.slice(2) : trimmed
}

function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false
  }

  const expected = normalizeEntityTag(etag)

  return header.split(',').some((candidate) => {
    const value = candidate.trim()

    return value === '*' || normalizeEntityTag(value) === expected
  })
}

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const rawFile = getRouterParam(event, 'file')
  const parsedFile = rawFile === undefined ? null : parseCrestFileName(rawFile)

  if (parsedFile === null) {
    return jsonError(event, 404, 'not_found')
  }

  const crest = getTeamCrest(
    getDatabase(),
    parsedId.id,
    parsedFile.teamId,
    parsedFile.hash,
  )

  if (crest.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  const etag = `"${crest.hash}"`

  setResponseHeader(event, 'cache-control', CREST_CACHE_CONTROL)
  setResponseHeader(event, 'etag', etag)
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'content-security-policy', CREST_CONTENT_SECURITY_POLICY)

  if (matchesIfNoneMatch(getRequestHeader(event, 'if-none-match'), etag)) {
    setResponseStatus(event, 304)
    return null
  }

  setResponseHeader(event, 'content-type', 'image/webp')
  setResponseHeader(event, 'content-length', crest.data.byteLength)

  return crest.data
})
