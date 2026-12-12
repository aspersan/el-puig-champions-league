import { describe, expect, it, vi } from 'vitest'
import {
  beginImportPreview, canApplyImport, describeImportError, describeImportLocation, finishImportPreview,
  readTeamImportFile, type ImportPreviewState,
} from '../../app/utils/admin-team-import'
import { MAX_TEAM_IMPORT_CSV_BYTES, TEAM_IMPORT_ERROR_MESSAGES, type TeamImportPreview } from '../../shared/team-import'

const initial: ImportPreviewState = { generation: 0, status: 'idle' }
const report: TeamImportPreview = {
  counts: { teams: 1, players: 1, errors: 0, warnings: 1, changes: 0 },
  teams: [], errors: [], warnings: [], changes: [],
}

describe('admin import preview eligibility', () => {
  it('only enables apply for a ready nonempty preview with no errors; warnings do not block', () => {
    const pending = beginImportPreview(initial, false)
    const ready = finishImportPreview(pending, pending.generation, { report })
    expect(canApplyImport(initial)).toBe(false)
    expect(canApplyImport(pending)).toBe(false)
    expect(canApplyImport(ready)).toBe(true)
    expect(canApplyImport({ ...ready, report: { ...report, counts: { ...report.counts, teams: 0 } } })).toBe(false)
    expect(canApplyImport({ ...ready, report: { ...report, counts: { ...report.counts, errors: 1 } } })).toBe(false)
  })

  it('disables apply on refresh and after a failed refresh while preserving the previous report', () => {
    const ready: ImportPreviewState = { generation: 1, status: 'ready', report }
    const pending = beginImportPreview(ready, true)
    const failed = finishImportPreview(pending, pending.generation, { error: 'Sin conexión' })
    expect(pending.report).toBe(report)
    expect(canApplyImport(pending)).toBe(false)
    expect(failed.report).toBe(report)
    expect(canApplyImport(failed)).toBe(false)
    const retry = beginImportPreview(failed, true)
    expect(canApplyImport(finishImportPreview(retry, retry.generation, { report }))).toBe(true)
  })

  it('clears the old report for a new file or option and ignores superseded responses', () => {
    const old = beginImportPreview({ generation: 1, status: 'ready', report }, true)
    const current = beginImportPreview(old, false)
    expect(current.report).toBeUndefined()
    expect(finishImportPreview(current, old.generation, { report })).toBe(current)
    expect(finishImportPreview(current, old.generation, { error: 'Anterior' })).toBe(current)
    expect(canApplyImport(finishImportPreview(current, current.generation, { report }))).toBe(true)
  })
})

describe('admin import file and messages', () => {
  it('does not read oversized, unsupported, or empty files', async () => {
    const text = vi.fn(async () => 'Equipo ficticio')
    await expect(readTeamImportFile({ name: 'prueba.csv', size: MAX_TEAM_IMPORT_CSV_BYTES + 1, text }))
      .resolves.toEqual({ error: TEAM_IMPORT_ERROR_MESSAGES.import_too_large })
    await expect(readTeamImportFile({ name: 'prueba.txt', size: 12, text }))
      .resolves.toEqual({ error: 'Selecciona un archivo CSV.' })
    await expect(readTeamImportFile({ name: 'prueba.csv', size: 0, text }))
      .resolves.toEqual({ error: 'El archivo CSV está vacío.' })
    expect(text).not.toHaveBeenCalled()
  })

  it('accepts UTF-8 at the byte limit and rejects replacement characters and read failures', async () => {
    const file = { name: 'PRUEBA.CSV', size: MAX_TEAM_IMPORT_CSV_BYTES }
    await expect(readTeamImportFile({ ...file, text: async () => 'Equipo Á' })).resolves.toEqual({ text: 'Equipo Á' })
    await expect(readTeamImportFile({ ...file, text: async () => 'Equipo \uFFFD' }))
      .resolves.toEqual({ error: TEAM_IMPORT_ERROR_MESSAGES.invalid_encoding })
    await expect(readTeamImportFile({ ...file, text: async () => { throw new Error('IO') } }))
      .resolves.toEqual({ error: 'No se pudo leer el archivo CSV. Vuelve a seleccionarlo.' })
  })

  it.each([
    [401, 'unauthorized'], [403, 'forbidden_origin'], [404, 'not_found'], [409, 'duplicate_name'],
    [413, 'import_too_large'], [422, 'invalid_encoding'], [422, 'import_validation_failed'],
    [503, 'import_busy'], [500, 'import_failed'],
  ] as const)('shows a fixed Spanish message for %s %s', (status, code) => {
    expect(describeImportError(code, status, 'apply')).toBe(TEAM_IMPORT_ERROR_MESSAGES[code])
  })

  it('distinguishes an uncertain apply from a failed preview', () => {
    expect(describeImportError('request_failed', null, 'apply')).toContain('comprueba el listado de equipos')
    expect(describeImportError('request_failed', null, 'preview')).toContain('No se pudo cargar la vista previa')
  })

  it('formats available row and column information only', () => {
    expect(describeImportLocation({ row: 3, teamName: 'Equipo Á', column: 'Jugador 2' }))
      .toBe('Fila 3 · Equipo Á · Columna Jugador 2')
    expect(describeImportLocation({ row: null, teamName: null, column: 2 })).toBe('Columna 2')
  })
})
