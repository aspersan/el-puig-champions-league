import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../../../database'
import { renameGroup } from '../../../../../services/groups'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { groupUpdateSchema } from '../../../../../validation/group'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const parsedGroupId = parsePositiveId(event, 'groupId')

  if (!parsedGroupId.ok) {
    return parsedGroupId.response
  }

  const body = await parseJsonBody(event, groupUpdateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = renameGroup(
    getDatabase(),
    parsedId.id,
    parsedGroupId.id,
    body.data,
  )

  if (result.status === 'not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'duplicate_name') {
    return jsonError(event, 409, 'duplicate_name')
  }

  return result.group
})
