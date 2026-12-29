import {
  defineEventHandler,
  getRequestHeader,
  readRawBody,
} from 'h3'
import { getDatabase } from '../../../../../../database'
import { putTeamCrest } from '../../../../../../services/team-crests'
import { processCrestImage } from '../../../../../../utils/crest-image'
import { jsonError } from '../../../../../../utils/http-errors'
import { CREST_MAX_INPUT_BYTES } from '../../../../../../utils/team-crest'
import {
  normalizeCrestContentType,
  resolveCrestTeamTarget,
} from '../../../../../../utils/team-crest-http'

export default defineEventHandler(async (event) => {
  const target = resolveCrestTeamTarget(event)

  if (!target.ok) {
    return target.response
  }

  const contentLengthHeader = getRequestHeader(event, 'content-length') ?? ''

  if (!/^\d+$/.test(contentLengthHeader)) {
    return jsonError(event, 413, 'image_too_large')
  }

  const declaredLength = Number(contentLengthHeader)

  if (!Number.isSafeInteger(declaredLength) || declaredLength > CREST_MAX_INPUT_BYTES) {
    return jsonError(event, 413, 'image_too_large')
  }

  const contentType = normalizeCrestContentType(
    getRequestHeader(event, 'content-type'),
  )

  if (contentType === null) {
    return jsonError(event, 415, 'unsupported_image_type')
  }

  let raw: Buffer | undefined

  try {
    raw = await readRawBody(event, false)
  } catch {
    return jsonError(event, 400, 'invalid_image')
  }

  const bytes = raw ?? Buffer.alloc(0)

  if (
    bytes.byteLength > CREST_MAX_INPUT_BYTES ||
    bytes.byteLength > declaredLength
  ) {
    return jsonError(event, 413, 'image_too_large')
  }

  const processed = await processCrestImage(bytes, contentType)

  if (processed.status === 'image_too_large') {
    return jsonError(event, 413, 'image_too_large')
  }

  if (processed.status === 'unsupported_image_type') {
    return jsonError(event, 415, 'unsupported_image_type')
  }

  if (processed.status === 'invalid_image') {
    return jsonError(event, 400, 'invalid_image')
  }

  if (processed.status === 'processing_unavailable') {
    console.error('[team-crests] Crest image processing is unavailable')
    return jsonError(event, 503, 'crest_processing_unavailable')
  }

  const result = putTeamCrest(
    getDatabase(),
    target.tournamentId,
    target.teamId,
    { webp: processed.webp, hash: processed.hash },
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  return result.team
})
