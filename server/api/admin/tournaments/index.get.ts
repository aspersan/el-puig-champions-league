import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { listTournaments } from '../../../services/tournaments'

export default defineEventHandler(() => ({
  tournaments: listTournaments(getDatabase(), { includeDrafts: true }),
}))
