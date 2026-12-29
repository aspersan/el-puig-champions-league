export type CrestFileLike = { type: string; size: number }
export type CrestFileValidation = { ok: true } | { ok: false; message: string }
export type CrestAction = 'upload' | 'remove'

export const CREST_MAX_FILE_BYTES = 2 * 1024 * 1024

const CREST_MESSAGES = {
  invalidType: 'El formato no es válido. Usa PNG, JPG o WebP.',
  tooLarge: 'La imagen supera los 2 MB.',
  unreadable: 'No se pudo leer la imagen. Prueba con otro archivo.',
  processingUnavailable: 'No se puede procesar la imagen ahora mismo. Inténtalo más tarde.',
  removeFailed: 'No se pudo quitar el escudo.',
  fallback: 'No se pudo guardar el escudo.',
} as const

function isAllowedCrestType(type: string): boolean {
  return type === 'image/png' || type === 'image/jpeg' || type === 'image/webp'
}

export function validateCrestFile(file: CrestFileLike): CrestFileValidation {
  const type = file.type.trim().toLowerCase()
  if (!isAllowedCrestType(type)) return { ok: false, message: CREST_MESSAGES.invalidType }
  if (!Number.isFinite(file.size) || file.size > CREST_MAX_FILE_BYTES) {
    return { ok: false, message: CREST_MESSAGES.tooLarge }
  }
  return { ok: true }
}

export function mapCrestErrorMessage(
  codeOrStatus: string | number | null | undefined,
  action: CrestAction = 'upload',
): string {
  const code = typeof codeOrStatus === 'string' ? codeOrStatus.trim().toLowerCase() : undefined
  const status = typeof codeOrStatus === 'number' ? codeOrStatus : undefined

  if (code === 'unsupported_image_type' || status === 415) return CREST_MESSAGES.invalidType
  if (code === 'image_too_large' || status === 413) return CREST_MESSAGES.tooLarge
  if (code === 'invalid_image' || status === 400) return CREST_MESSAGES.unreadable
  if (code === 'crest_processing_unavailable' || status === 503) return CREST_MESSAGES.processingUnavailable
  return action === 'remove' ? CREST_MESSAGES.removeFailed : CREST_MESSAGES.fallback
}

export function hasUploadedCrest(badgePath?: string | null): boolean {
  return typeof badgePath === 'string' && badgePath.startsWith('/api/tournaments/')
}
