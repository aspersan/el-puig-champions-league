import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { deleteGroup } from '../../../../../services/groups'
import { jsonError, parsePositiveId } from '../../../../../utils/http-errors'

export default defineEventHandler((event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedGroupId = parsePositiveId(event, 'groupId')

  if (!parsedGroupId.ok) {
    return parsedGroupId.response
  }

  const result = deleteGroup(
    getDatabase(),
    parsedId.id,
    parsedGroupId.id,
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'has_matches') {
    return jsonError(event, 409, 'group_has_matches')
  }

  return { ok: true }
})
