import {
  MAX_TEAM_IMPORT_CSV_BYTES, TEAM_IMPORT_ERROR_MESSAGES, type TeamImportLocation, type TeamImportPreview,
} from '../../shared/team-import'

export interface ImportPreviewState {
  generation: number
  status: 'idle' | 'reading' | 'previewing' | 'ready' | 'error'
  report?: TeamImportPreview
  error?: string
}

export function beginImportPreview(state: ImportPreviewState, preserveReport: boolean): ImportPreviewState {
  return {
    generation: state.generation + 1,
    status: 'reading',
    report: preserveReport ? state.report : undefined,
  }
}

export function finishImportPreview(
  state: ImportPreviewState,
  generation: number,
  result: { report: TeamImportPreview } | { error: string },
): ImportPreviewState {
  if (state.generation !== generation || (state.status !== 'reading' && state.status !== 'previewing')) return state
  return 'report' in result
    ? { generation, status: 'ready', report: result.report }
    : { ...state, status: 'error', error: result.error }
}

export function canApplyImport(state: ImportPreviewState): boolean {
  return state.status === 'ready' && !!state.report && state.report.counts.teams > 0 && state.report.counts.errors === 0
}

export async function readTeamImportFile(
  file: Pick<File, 'name' | 'size' | 'text'>,
): Promise<{ text: string } | { error: string }> {
  if (!file.name.toLowerCase().endsWith('.csv')) return { error: 'Selecciona un archivo CSV.' }
  if (file.size > MAX_TEAM_IMPORT_CSV_BYTES) return { error: TEAM_IMPORT_ERROR_MESSAGES.import_too_large }
  if (file.size === 0) return { error: 'El archivo CSV está vacío.' }

  try {
    const text = await file.text()
    return text.includes('\uFFFD')
      ? { error: TEAM_IMPORT_ERROR_MESSAGES.invalid_encoding }
      : { text }
  } catch {
    return { error: 'No se pudo leer el archivo CSV. Vuelve a seleccionarlo.' }
  }
}

export function describeImportError(code: string, status: number | null, mode: 'preview' | 'apply'): string {
  const messages = TEAM_IMPORT_ERROR_MESSAGES
  switch (status) {
    case 400: return code === 'invalid_id' ? messages.invalid_id : messages.invalid_request
    case 401: return messages.unauthorized
    case 403: return messages.forbidden_origin
    case 404: return messages.not_found
    case 409: return messages.duplicate_name
    case 413: return messages.import_too_large
    case 422: return code === 'invalid_encoding' ? messages.invalid_encoding : messages.import_validation_failed
    case 503:
      if (code === 'import_busy') return messages.import_busy
      break
    case 500:
      if (code === 'import_failed') return messages.import_failed
      break
  }
  return mode === 'apply'
    ? 'No se pudo confirmar la importación. Pulsa Actualizar y comprueba el listado de equipos antes de volver a intentarlo.'
    : 'No se pudo cargar la vista previa. Pulsa Actualizar para reintentar.'
}

export function describeImportLocation({ row, teamName, column }: TeamImportLocation): string {
  return [
    row === null ? null : `Fila ${row}`,
    teamName,
    column === null ? null : `Columna ${column}`,
  ].filter(Boolean).join(' · ')
}
