import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../../../database'
import { updateTvDisplayState } from '../../../../services/tv-display'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../utils/http-errors'
import { tvDisplayStateSchema } from '../../../../validation/tv-display'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, tvDisplayStateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = updateTvDisplayState(
    getDatabase(),
    parsedId.id,
    body.data,
  )

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  return { display: result.display, revision: result.revision }
})
