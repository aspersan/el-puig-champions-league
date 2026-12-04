import { defineEventHandler } from 'h3'
import { clearAdminSession } from '../../utils/session'

export default defineEventHandler(async (event) => {
  await clearAdminSession(event)

  return { ok: true }
})
