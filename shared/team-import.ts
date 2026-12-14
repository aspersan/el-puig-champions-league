export const MAX_TEAM_IMPORT_CSV_BYTES = 256 * 1024
export const MAX_TEAM_IMPORT_RECORDS = 100

export const TEAM_IMPORT_ERROR_MESSAGES = {
  invalid_id: 'El enlace del torneo no es válido.',
  invalid_request: 'No se pudo leer la solicitud de importación.',
  unauthorized: 'La sesión ha caducado. Vuelve a iniciar sesión.',
  forbidden_origin: 'No se pudo completar la solicitud. Recarga el panel.',
  not_found: 'El torneo ya no está disponible.',
  import_too_large: 'El CSV supera el límite de tamaño.',
  import_validation_failed: 'El CSV contiene errores o no tiene equipos para importar. Revisa la vista previa.',
  invalid_encoding: 'Vuelve a exportar el archivo como CSV UTF-8.',
  duplicate_name: 'Ya existe un equipo con ese nombre en este torneo. Actualiza la vista previa.',
  import_busy: 'La base de datos está ocupada. Inténtalo de nuevo.',
  import_failed: 'No se pudo completar la importación.',
} as const

export interface TeamImportLocation {
  row: number | null
  teamName: string | null
  column: string | number | null
}

export interface TeamImportIssue extends TeamImportLocation {
  code: string
  message: string
}

export interface TeamImportChange extends TeamImportLocation {
  before: string
  after: string
}

export interface TeamImportPreview {
  counts: { teams: number; players: number; errors: number; warnings: number; changes: number }
  teams: { row: number; teamName: string; playerCount: number; hasCaptain: boolean }[]
  errors: TeamImportIssue[]
  warnings: TeamImportIssue[]
  changes: TeamImportChange[]
}

export interface TeamImportResult {
  importedTeamCount: number
  importedPlayerCount: number
}
