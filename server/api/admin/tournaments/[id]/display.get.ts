import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../../../database'
import { getTvDisplayState } from '../../../../services/tv-display'
import { jsonError, parsePositiveId } from '../../../../utils/http-errors'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const display = getTvDisplayState(getDatabase(), parsedId.id)

  if (display === null) {
    return jsonError(event, 404, 'not_found')
  }

  return display
})
