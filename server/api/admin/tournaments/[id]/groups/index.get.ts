import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { listGroups } from '../../../../../services/groups'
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

  return listGroups(db, parsedId.id)
})
