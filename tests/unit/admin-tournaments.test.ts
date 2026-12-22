import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { TournamentDto } from '../../server/services/tournaments'
import { tournamentCreateSchema } from '../../server/validation/tournament'
import {
  adminTournamentPath, buildTournamentCreate, buildTournamentPatch, canOfferTournamentClose,
  describeTournamentError, describeTournamentIssues, knockoutSettingsLockedMessage,
  tournamentCloseBlock, tournamentForm, tournamentFormChanged, recoveredTournamentId,
  tournamentResult, tournamentSelectionBadge, tournamentStatusLabels,
} from '../../app/utils/admin-tournaments'

const saved: TournamentDto = {
  ...tournamentCreateSchema.parse({ name: 'Edición sintética', date: '2031-02-14', location: 'Pabellón de prueba' }),
  id: 1,
  revision: 0,
  coverImagePath: null,
  createdAt: '2031-02-01T10:00:00.000Z',
  updatedAt: '2031-02-01T10:00:00.000Z',
}

const final: MatchDto = {
  id: 3,
  tournamentId: saved.id,
  stage: 'final',
  groupId: null,
  roundNumber: null,
  matchOrder: 3,
  homeTeam: { id: 1, name: 'Equipo Azul', badgePath: null, shirtColor: null },
  awayTeam: { id: 2, name: 'Equipo Verde', badgePath: null, shirtColor: null },
  homeLabel: null,
  awayLabel: null,
  scheduledAt: null,
  status: 'finished',
  homeGoals: 1,
  awayGoals: 2,
  homeFouls: 0,
  awayFouls: 0,
}

describe('admin tournament form', () => {
  it('creates with only the trimmed name and leaves defaults to the server', () => {
    expect(buildTournamentCreate('  Edición sintética  ')).toEqual({ success: true, data: { name: saved.name } })
    expect(buildTournamentCreate('   ').success).toBe(false)
    expect(buildTournamentCreate('x'.repeat(101)).success).toBe(false)
  })

  it('distinguishes unsaved input from an effective no-op', () => {
    const form = tournamentForm(saved)
    expect(tournamentFormChanged(form, saved)).toBe(false)
    const draft = { ...form, name: ` ${saved.name} ` }
    expect(tournamentFormChanged(draft, saved)).toBe(true)
    expect(buildTournamentPatch(draft, saved)).toEqual({ success: true, data: null })
  })

  it('normalizes changed fields only, preserving zero and allowing nullable fields to be cleared', () => {
    const existing = { ...saved, startTime: '10:00', pointsWin: 3, breakBetweenMin: 5, durationFinalMin: 10 }
    const draft = {
      ...tournamentForm(existing), location: ' ', date: '', startTime: '', durationFinalMin: '',
      year: '2032', durationGroupMin: '8', pointsWin: '0', breakBetweenMin: '0', thirdPlaceMatch: true,
    }
    expect(buildTournamentPatch(draft, existing)).toEqual({
      success: true,
      data: {
        location: null, date: null, startTime: null, durationFinalMin: null, year: 2032,
        durationGroupMin: 8, pointsWin: 0, breakBetweenMin: 0, thirdPlaceMatch: true,
      },
    })
  })

  it('does not send legacy tiebreakers or archival fields when changing settings', () => {
    const legacy: TournamentDto = { ...saved, tiebreakers: ['points'], notes: 'Privado', status: 'finished' }
    const draft = { ...tournamentForm(legacy), location: 'Pista exterior' }
    expect(buildTournamentPatch(draft, legacy)).toEqual({ success: true, data: { location: 'Pista exterior' } })
  })

  it('maps rejected dates, decimals, out-of-range values and blank required numbers to Spanish', () => {
    const draft = {
      ...tournamentForm(saved), date: '2031-02-29', pointsWin: '', pointsDraw: '1.5',
      durationFinalMin: '241', qualifiersPerGroup: '0',
    }
    const patch = buildTournamentPatch(draft, saved)
    if (patch.success) throw new Error('Expected invalid settings')
    expect(describeTournamentIssues(patch.error.issues)).toEqual({
      message: 'Revisa los campos indicados.',
      fields: {
        date: 'Introduce una fecha válida.',
        pointsWin: 'Introduce un número entero entre 0 y 20.',
        pointsDraw: 'Introduce un número entero entre 0 y 20.',
        durationFinalMin: 'Introduce una duración de entre 1 y 240 minutos.',
        qualifiersPerGroup: 'Introduce entre 1 y 16 clasificados por grupo.',
      },
    })
  })

  it('maps API issues and the bracket and delete conflicts without rendering raw messages', () => {
    expect(describeTournamentIssues([{ path: 'startTime', code: 'invalid_format' }]).fields.startTime)
      .toBe('Introduce una hora válida.')
    expect(describeTournamentIssues([{ path: 'name', code: 'unrecognized_keys' }]).fields).toEqual({})
    expect(describeTournamentError({ error: 'name_mismatch' }, 'delete')).toBe('El nombre no coincide con el del torneo.')
    expect(describeTournamentError({ error: 'knockout_matches_exist' }, 'settings')).toBe(knockoutSettingsLockedMessage)
    expect(describeTournamentError({ error: 'invalid_request' }, 'reopen')).toBe('No se pudo validar el estado del torneo.')
  })
})

describe('tournament lifecycle display', () => {
  it('blocks closing with no final or an unfinished final', () => {
    expect(tournamentCloseBlock([{ stage: 'semifinal', status: 'finished' }])).toContain('no tiene un partido de final')
    expect(tournamentCloseBlock([{ stage: 'final', status: 'scheduled' }])).toContain('Finaliza el partido de la final')
  })

  it('requires all other fixtures to be finished even when the final is finished', () => {
    expect(tournamentCloseBlock([final, { stage: 'third_place', status: 'live' }])).toContain('partidos pendientes')
    expect(tournamentCloseBlock([final, { stage: 'third_place', status: 'finished' }, { stage: 'group', status: 'finished' }])).toBe('')
    expect(tournamentStatusLabels.finished).toBe('Finalizado')
  })

  it('derives both places from a finished final and uses historical names only without a final', () => {
    const legacy = { championName: 'Campeón anterior', runnerUpName: 'Subcampeón anterior' }
    expect(tournamentResult(legacy, [final])).toEqual({ champion: 'Equipo Verde', runnerUp: 'Equipo Azul' })
    expect(tournamentResult(legacy, [{ ...final, homeGoals: 3 }])).toEqual({ champion: 'Equipo Azul', runnerUp: 'Equipo Verde' })
    expect(tournamentResult(legacy, [{ ...final, status: 'live' }])).toBeUndefined()
    expect(tournamentResult(legacy, [{ ...final, homeGoals: 2 }])).toBeUndefined()
    expect(tournamentResult(legacy, [])).toEqual({ champion: legacy.championName, runnerUp: legacy.runnerUpName })
  })
})

describe('tournament close prompt', () => {
  it('offers closing only for an in-progress tournament whose matches are all finished', () => {
    expect(canOfferTournamentClose('in_progress', [final])).toBe(true)
    expect(canOfferTournamentClose('in_progress', [final, { stage: 'third_place', status: 'finished' }])).toBe(true)
    expect(canOfferTournamentClose('draft', [final])).toBe(false)
    expect(canOfferTournamentClose('finished', [final])).toBe(false)
    expect(canOfferTournamentClose('in_progress', [])).toBe(false)
    expect(canOfferTournamentClose('in_progress', [{ stage: 'semifinal', status: 'finished' }])).toBe(false)
    expect(canOfferTournamentClose('in_progress', [{ stage: 'final', status: 'scheduled' }])).toBe(false)
    expect(canOfferTournamentClose('in_progress', [{ stage: 'final', status: 'live' }])).toBe(false)
    expect(canOfferTournamentClose('in_progress', [final, { stage: 'third_place', status: 'scheduled' }])).toBe(false)
  })
})

describe('admin tournament selection', () => {
  it('distinguishes the explicit active edition, automatic default and other editions', () => {
    expect(tournamentSelectionBadge({ id: 3, isActive: true }, 3)).toBe('Activo')
    expect(tournamentSelectionBadge({ id: 3, isActive: false }, 3)).toBe('Predeterminado')
    expect(tournamentSelectionBadge({ id: 3, isActive: false }, 2)).toBeUndefined()
    expect(tournamentSelectionBadge({ id: 3, isActive: false }, null)).toBeUndefined()
  })

  it('only offers a different resolved default after an unavailable edition', () => {
    expect(recoveredTournamentId(2, '3')).toBe(2)
    expect(recoveredTournamentId(3, '3')).toBeNull()
    expect(recoveredTournamentId(null, '3')).toBeNull()
    expect(adminTournamentPath('eliminatorias', 3)).toBe('/admin/eliminatorias/3')
  })

  it('maps rejected and unconfirmed activation requests to Spanish', () => {
    expect(describeTournamentError({ error: 'invalid_request' }, 'setActive')).toBe('Selecciona un torneo válido.')
    expect(describeTournamentError({ error: 'not_found' }, 'setActive')).toContain('ya no está disponible')
    expect(describeTournamentError({ error: 'unauthorized' }, 'setActive')).toContain('La sesión ha caducado')
    for (const error of ['forbidden_origin', 'request_failed']) {
      expect(describeTournamentError({ error }, 'setActive')).toContain('No se pudo confirmar el cambio')
    }
  })
})
