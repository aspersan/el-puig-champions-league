import { describe, expect, it } from 'vitest'
import {
  CREST_MAX_FILE_BYTES,
  hasUploadedCrest,
  mapCrestErrorMessage,
  validateCrestFile,
} from '../../app/utils/admin-team-crest'

describe('validateCrestFile', () => {
  it('accepts PNG, JPEG and WebP up to 2 MiB', () => {
    expect(CREST_MAX_FILE_BYTES).toBe(2 * 1024 * 1024)
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      expect(validateCrestFile({ type, size: 0 })).toEqual({ ok: true })
      expect(validateCrestFile({ type, size: 1024 })).toEqual({ ok: true })
      expect(validateCrestFile({ type, size: CREST_MAX_FILE_BYTES })).toEqual({ ok: true })
    }
  })

  it('rejects unsupported formats with the Spanish message', () => {
    const message = 'El formato no es válido. Usa PNG, JPG o WebP.'
    for (const type of ['', 'image/gif', 'image/svg+xml', 'application/pdf', 'image/png; charset=utf-8']) {
      expect(validateCrestFile({ type, size: 100 })).toEqual({ ok: false, message })
    }
  })

  it('rejects files larger than 2 MiB with the Spanish message', () => {
    expect(validateCrestFile({ type: 'image/jpeg', size: CREST_MAX_FILE_BYTES + 1 }))
      .toEqual({ ok: false, message: 'La imagen supera los 2 MB.' })
    expect(validateCrestFile({ type: 'image/webp', size: Number.POSITIVE_INFINITY }))
      .toEqual({ ok: false, message: 'La imagen supera los 2 MB.' })
  })
})

describe('mapCrestErrorMessage', () => {
  it('maps server error codes and HTTP statuses to Spanish messages', () => {
    expect(mapCrestErrorMessage('unsupported_image_type')).toBe('El formato no es válido. Usa PNG, JPG o WebP.')
    expect(mapCrestErrorMessage(415)).toBe('El formato no es válido. Usa PNG, JPG o WebP.')
    expect(mapCrestErrorMessage('image_too_large')).toBe('La imagen supera los 2 MB.')
    expect(mapCrestErrorMessage(413)).toBe('La imagen supera los 2 MB.')
    expect(mapCrestErrorMessage('invalid_image')).toBe('No se pudo leer la imagen. Prueba con otro archivo.')
    expect(mapCrestErrorMessage(400)).toBe('No se pudo leer la imagen. Prueba con otro archivo.')
    expect(mapCrestErrorMessage('crest_processing_unavailable'))
      .toBe('No se puede procesar la imagen ahora mismo. Inténtalo más tarde.')
    expect(mapCrestErrorMessage(503))
      .toBe('No se puede procesar la imagen ahora mismo. Inténtalo más tarde.')
  })

  it('falls back to the upload or remove message', () => {
    expect(mapCrestErrorMessage('not_found')).toBe('No se pudo guardar el escudo.')
    expect(mapCrestErrorMessage('request_failed')).toBe('No se pudo guardar el escudo.')
    expect(mapCrestErrorMessage(null)).toBe('No se pudo guardar el escudo.')
    expect(mapCrestErrorMessage(undefined)).toBe('No se pudo guardar el escudo.')
    expect(mapCrestErrorMessage('not_found', 'remove')).toBe('No se pudo quitar el escudo.')
    expect(mapCrestErrorMessage(404, 'remove')).toBe('No se pudo quitar el escudo.')
    expect(mapCrestErrorMessage(null, 'remove')).toBe('No se pudo quitar el escudo.')
  })
})

describe('hasUploadedCrest', () => {
  it('recognizes only URLs served by the uploaded crest endpoint', () => {
    expect(hasUploadedCrest('/api/tournaments/3/crests/7-0123456789abcdef.webp')).toBe(true)
    expect(hasUploadedCrest('/escudos/orbita-fc.webp')).toBe(false)
    expect(hasUploadedCrest('escudos/orbita-fc.webp')).toBe(false)
    expect(hasUploadedCrest('/api/tournaments')).toBe(false)
    expect(hasUploadedCrest('')).toBe(false)
    expect(hasUploadedCrest(null)).toBe(false)
    expect(hasUploadedCrest(undefined)).toBe(false)
  })
})
