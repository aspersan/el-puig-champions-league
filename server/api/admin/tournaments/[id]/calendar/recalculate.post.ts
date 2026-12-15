import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { recalculateScheduledTimes } from '../../../../../services/calendar'
import { getTournament } from '../../../../../services/tournaments'
import { jsonError, parsePositiveId } from '../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const db = getDatabase()
  const tournament = getTournament(db, parsedId.id)

  if (tournament === null) {
    return jsonError(event, 404, 'not_found')
  }

  const result = recalculateScheduledTimes(db, parsedId.id)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'recalculated') {
    return {
      ok: true,
      matchCount: result.matchCount,
      scheduledCount: result.scheduledCount,
      changedCount: result.changedCount,
      clearedCount: result.clearedCount,
      revision: result.revision,
    }
  }

  return jsonError(event, 409, result.status)
})
