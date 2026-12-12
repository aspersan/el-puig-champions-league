import type { TournamentDto } from '../../server/services/tournaments'
import type { ApiErrorBody, ApiIssue } from '../../server/utils/http-errors'
import { tournamentCreateSchema } from '../../server/validation/tournament'

export const tournamentStatusLabels = {
  draft: 'Borrador',
  in_progress: 'En curso',
  finished: 'Finalizado',
} satisfies Record<TournamentDto['status'], string>

type FieldIssue = Pick<ApiIssue, 'code'> & { path: string | readonly PropertyKey[] }
const fieldMessages = {
  name: 'Introduce un nombre de entre 1 y 100 caracteres.',
} as const

export function buildTournamentCreate(name: string) {
  // Use the server's name validation without expanding its defaults into the request.
  return tournamentCreateSchema.pick({ name: true }).safeParse({ name })
}

export function describeTournamentIssues(issues: readonly FieldIssue[] = []) {
  const fields: { name?: string } = {}
  for (const issue of issues) {
    const path = typeof issue.path === 'string' ? issue.path : issue.path.join('.')
    if (issue.code !== 'unrecognized_keys' && path === 'name') fields.name = fieldMessages.name
  }
  return {
    fields,
    message: Object.keys(fields).length ? 'Revisa los campos indicados.' : 'Revisa los datos del formulario.',
  }
}

export function describeTournamentError(error: ApiErrorBody, action: 'create' | 'read') {
  switch (error.error) {
    case 'forbidden_origin': return 'No se pudo completar la solicitud. Recarga el panel e inténtalo de nuevo.'
    case 'invalid_request':
      return describeTournamentIssues(error.issues).message
    default:
      return action === 'read'
        ? 'No se pudieron cargar los datos. Inténtalo de nuevo.'
        : 'No se pudo confirmar el guardado. Actualiza los datos antes de volver a intentarlo.'
  }
}
