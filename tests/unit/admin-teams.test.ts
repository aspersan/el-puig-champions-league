import { describe, expect, it } from 'vitest'
import {
  buildRosterPayload,
  buildTeamCreate,
  buildTeamPatch,
  defaultTeamTournament,
  describeTeamError,
  describeTeamIssues,
  filterTeams,
  isTeamRouteId,
  rosterChanged,
  rosterDraft,
  setRosterCaptain,
  teamForm,
  withInitialRoster,
  type RosterRow,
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

function row(name: string, isCaptain = false): RosterRow {
  return { key: Symbol(), name, isCaptain }
}

describe('admin roster drafts', () => {
  it('builds a normalized, ordered payload without local keys or player IDs', () => {
    const result = buildRosterPayload([row('  Astro   Uno ', true), row('Cometa'), row(' Nebulosa ')])
    expect(result).toEqual({ success: true, data: { captain: 'Astro Uno', players: ['Cometa', 'Nebulosa'] } })
    if (!result.success) throw new Error('Expected a valid roster')
    expect(withInitialRoster(original, result.data)).toEqual({ ...original, roster: result.data })
  })

  it('sends an empty roster on replacement and omits it on create', () => {
    const result = buildRosterPayload([])
    expect(result).toEqual({ success: true, data: { captain: null, players: [] } })
    if (!result.success) throw new Error('Expected an empty roster')
    expect(withInitialRoster(original, result.data)).toEqual(original)
  })

  it.each([true, false])('allows 12 and rejects 13 with captain present: %s', (hasCaptain) => {
    const rows = Array.from({ length: 12 }, (_, index) => row(`Astro ${index}`, hasCaptain && index === 0))
    expect(buildRosterPayload(rows).success).toBe(true)
    const result = buildRosterPayload([...rows, row('Astro extra')])
    if (result.success) throw new Error('Expected the roster limit to apply')
    expect(describeTeamIssues(result.issues).roster?.limit).toContain('hasta 12 jugadores')
  })

  it('swaps the captain and promoted player without dropping rows or replacing their keys', () => {
    const captain = row('Astro', true)
    const first = row('Cometa')
    const promoted = row('Nebulosa')
    const last = row('Púlsar')
    const rows = [captain, first, promoted, last]
    expect(setRosterCaptain(rows, promoted.key)).toEqual([
      { ...promoted, isCaptain: true },
      first,
      { ...captain, isCaptain: false },
      last,
    ])
    expect(rows[0]).toEqual(captain)
  })

  it('moves a player to the front when there was no captain', () => {
    const first = row('Cometa')
    const second = row('Nebulosa')
    expect(setRosterCaptain([first, second], second.key)).toEqual([{ ...second, isCaptain: true }, first])
  })

  it('flags duplicates after normalizing case and spaces, including against the captain', () => {
    const result = buildRosterPayload([
      row('Astro Uno', true), row(' Cometa '), row('astro   uno'), row('COMETA'),
    ])
    if (result.success) throw new Error('Expected duplicate roster names')
    expect(describeTeamIssues(result.issues).roster?.players).toEqual({
      1: 'Este nombre ya está en la plantilla.',
      2: 'Este nombre ya está en la plantilla.',
    })
  })

  it('keeps the name requirement on each present row, including a blank captain', () => {
    const result = buildRosterPayload([row('  ', true), row(''), row('x'.repeat(61))])
    if (result.success) throw new Error('Expected invalid roster names')
    const message = 'Introduce un nombre de entre 1 y 60 caracteres.'
    expect(describeTeamIssues(result.issues).roster).toEqual({
      captain: message,
      players: { 0: message, 1: message },
    })
  })

  it('maps both PUT and nested POST issue paths to captain, player index and roster limit', () => {
    for (const prefix of ['', 'roster.']) {
      const error = describeTeamError({
        error: 'invalid_request',
        issues: [
          { path: `${prefix}captain`, code: 'too_big', message: 'invalid' },
          { path: `${prefix}players.1`, code: 'custom', message: 'duplicate' },
          { path: `${prefix}players`, code: 'custom', message: 'limit' },
        ],
      }, 'team', 'write')
      expect(error.roster).toEqual({
        captain: 'Introduce un nombre de entre 1 y 60 caracteres.',
        players: { 1: 'Este nombre ya está en la plantilla.' },
        limit: 'La plantilla admite hasta 12 jugadores, incluido el capitán.',
      })
    }
  })

  it('uses the saved order and detects draft changes independently of local keys', () => {
    const saved = [
      { id: 8, name: 'Astro', isCaptain: true, sortOrder: 0 },
      { id: 6, name: 'Cometa', isCaptain: false, sortOrder: 1 },
    ]
    const draft = rosterDraft(saved)
    expect(draft.map(player => player.name)).toEqual(['Astro', 'Cometa'])
    expect(rosterChanged(draft, saved)).toBe(false)
    expect(rosterChanged(setRosterCaptain(draft, draft[1]!.key), saved)).toBe(true)
    expect(rosterChanged([], saved)).toBe(true)
  })
})
