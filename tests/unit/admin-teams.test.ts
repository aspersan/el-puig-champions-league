import { describe, expect, it } from 'vitest'
import {
  buildTeamCreate,
  buildTeamPatch,
  defaultTeamTournament,
  describeTeamError,
  describeTeamIssues,
  filterTeams,
  isTeamRouteId,
  teamForm,
} from '../../app/utils/admin-teams'

const original = {
  name: 'Órbita FC',
  shirtColor: '#2563EB',
  cycle: 'Ciclo ficticio',
  captainEmail: 'orbita@example.test',
} as const

describe('admin team payloads', () => {
  it('creates only team details, trimming text and normalizing the shirt color', () => {
    const result = buildTeamCreate({
      name: ' Órbita FC ',
      shirtColor: '#2563eb',
      cycle: ' Ciclo ficticio ',
      captainEmail: ' orbita@example.test ',
    })
    expect(result).toMatchObject({ success: true, data: original })
    if (result.success) expect(Object.keys(result.data)).toEqual(Object.keys(original))
  })

  it('sends null for optional create fields left blank', () => {
    expect(buildTeamCreate({ ...teamForm(), name: 'Órbita FC' })).toMatchObject({
      success: true,
      data: { name: 'Órbita FC', shirtColor: null, cycle: null, captainEmail: null },
    })
  })

  it('only patches changed fields and clears nullable fields explicitly', () => {
    expect(buildTeamPatch({ ...original, name: 'Cometa FC' }, original)).toEqual({ name: 'Cometa FC' })
    expect(buildTeamPatch({ ...original, shirtColor: null, cycle: null, captainEmail: null }, original))
      .toEqual({ shirtColor: null, cycle: null, captainEmail: null })
    expect(buildTeamPatch(original, original)).toEqual({})
  })
})

describe('admin team messages', () => {
  it('localizes client schema issues and server issue paths by field', () => {
    const result = buildTeamCreate({ name: ' ', shirtColor: '#000000', cycle: 'x'.repeat(81), captainEmail: 'invalid' })
    expect(result.success).toBe(false)
    if (result.success) throw new Error('Expected invalid team details')

    const local = describeTeamIssues(result.error.issues)
    expect(local.fields).toEqual({
      name: 'Introduce un nombre de entre 1 y 60 caracteres.',
      shirtColor: 'Selecciona un color de la lista.',
      cycle: 'El ciclo no puede superar los 80 caracteres.',
      captainEmail: 'Introduce un correo válido de hasta 254 caracteres.',
    })
    expect(describeTeamError({
      error: 'invalid_request',
      issues: result.error.issues.map(issue => ({ ...issue, path: issue.path.join('.') })),
    }, 'team', 'write')).toEqual(local)
  })

  it('falls back safely for missing, form-level and unrecognized issues', () => {
    const fallback = { fields: {}, message: 'No se pudieron validar los datos. Revisa el formulario.' }
    expect(describeTeamIssues()).toEqual(fallback)
    expect(describeTeamIssues([
      { code: 'invalid_json', path: '' },
      { code: 'unrecognized_keys', path: 'name' },
      { code: 'invalid_type', path: 'unexpected' },
    ])).toEqual(fallback)
  })

  it('distinguishes duplicate names, missing targets and match restrictions', () => {
    expect(describeTeamError({ error: 'duplicate_name' }, 'team', 'write').fields?.name)
      .toContain('Ya existe un equipo')
    expect(describeTeamError({ error: 'not_found' }, 'tournament', 'write').message)
      .toContain('El torneo')
    expect(describeTeamError({ error: 'not_found' }, 'team', 'read').message)
      .toContain('El equipo')
    expect(describeTeamError({ error: 'team_has_matches' }, 'team', 'write').message)
      .toContain('tiene partidos asociados')
    expect(describeTeamError({ error: 'forbidden_origin' }, 'team', 'write').message)
      .toContain('Recarga el panel')
  })
})

describe('admin team navigation and filtering', () => {
  it('filters only on name, ignoring case and surrounding query spaces, in server order', () => {
    const teams = [
      { name: 'Cometa Azul', cycle: null },
      { name: 'Nebulosa', cycle: 'Cometa' },
      { name: 'Singularidad Cometa', cycle: null },
    ]
    expect(filterTeams(teams, ' cOmEtA  ')).toEqual([teams[0], teams[2]])
    expect(filterTeams(teams, '   ')).toEqual(teams)
    expect(filterTeams(teams, 'Órbita')).toEqual([])
  })

  it('prefers the first running tournament, then the first finished one, never a draft', () => {
    const draft = { id: 3, status: 'draft' } as const
    const closed = { id: 2, status: 'finished' } as const
    const active = { id: 1, status: 'in_progress' } as const
    expect(defaultTeamTournament([draft, closed, active])).toEqual(active)
    expect(defaultTeamTournament([draft, closed])).toEqual(closed)
    expect(defaultTeamTournament([draft])).toBeUndefined()
    expect(defaultTeamTournament([])).toBeUndefined()
  })

  it('rejects invalid IDs before interpolating API paths', () => {
    expect(isTeamRouteId('12')).toBe(true)
    for (const id of ['', '0', '01', '-1', '..', '1/teams', '9007199254740992']) {
      expect(isTeamRouteId(id)).toBe(false)
    }
  })
})
