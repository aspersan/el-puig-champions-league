import { defineEventHandler, setResponseStatus } from 'h3'
import { getDatabase } from '../../../../../database'
import { createGroup } from '../../../../../services/groups'
import {
  jsonError,
  parseJsonBody,
  parsePositiveId,
} from '../../../../../utils/http-errors'
import { groupCreateSchema } from '../../../../../validation/group'

export default defineEventHandler(async (event) => {
  const parsedId = parsePositiveId(event)

  if (!parsedId.ok) {
    return parsedId.response
  }

  const body = await parseJsonBody(event, groupCreateSchema)

  if (!body.ok) {
    return body.response
  }

  const result = createGroup(getDatabase(), parsedId.id, body.data)

  if (result.status === 'tournament_not_found') {
    return jsonError(event, 404, 'not_found')
  }

  if (result.status === 'duplicate_name') {
    return jsonError(event, 409, 'duplicate_name')
  }

  setResponseStatus(event, 201)

  return result.group
})
