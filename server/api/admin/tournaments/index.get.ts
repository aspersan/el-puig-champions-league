import { defineEventHandler } from 'h3'
import { getDatabase } from '../../../database'
import { getAdminTournamentList } from '../../../services/tournaments'

export default defineEventHandler(() => getAdminTournamentList(getDatabase()))
