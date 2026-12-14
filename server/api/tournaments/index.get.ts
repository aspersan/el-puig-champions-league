import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../database'
import { getPublicTournamentList } from '../../services/tournaments'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  return getPublicTournamentList(getDatabase())
})
