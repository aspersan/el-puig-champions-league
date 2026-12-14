import { defineEventHandler } from 'h3'
import { handleTeamImport } from '../../../../../../utils/team-import-http'

export default defineEventHandler(event => handleTeamImport(event, 'preview'))
