import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../../database'
import { getLiveState } from '../../../services/match-live'
import { getTournament } from '../../../services/tournaments'
import {
  jsonError,
  parsePositiveId,
  parseQuery,
} from '../../../utils/http-errors'
import { liveStateQuerySchema } from '../../../validation/query'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const query = parseQuery(event, liveStateQuerySchema)

  if (!query.ok) {
    return query.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null || tournament.status === 'draft') {
    return jsonError(event, 404, 'not_found')
  }

  if (
    query.data.since !== undefined &&
    query.data.since === tournament.revision
  ) {
    return { changed: false }
  }

  const liveState = getLiveState(db, parsedId.id)

  if (liveState === null) {
    return jsonError(event, 404, 'not_found')
  }

  return liveState
})
