import { defineEventHandler, setResponseHeader } from 'h3'
import { getDatabase } from '../../database'
import {
  listTournaments,
  pickCurrentTournament,
  toPublicTournamentDto,
} from '../../services/tournaments'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'cache-control', 'no-store')

  const tournaments = listTournaments(getDatabase(), {
    includeDrafts: false,
  }).map(toPublicTournamentDto)
  const current = pickCurrentTournament(tournaments)

  return {
    current: current?.id ?? null,
    tournaments,
  }
})
