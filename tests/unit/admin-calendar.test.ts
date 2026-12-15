import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import {
  buildTimingPatch, calendarFixtureLocks, calendarGenerationBlocks, calendarKnockoutRounds, calendarRounds, describeCalendarError,
  describeTimingIssues, kickoffLabel, kickoffToLocal, localKickoffToUtc, publicationBlock, recalculationClearedMessage,
  recalculationMessage, timingForm, timingReady,
  type TimingSettings,
} from '../../app/utils/admin-calendar'
import { matchSideName } from '../../app/utils/match-display'

const settings: TimingSettings = { date: '2026-12-18', startTime: '09:00', durationGroupMin: 8, breakBetweenMin: 0 }

describe('admin calendar settings', () => {
  it('normalizes inputs and sends only the changed timing fields', () => {
    expect(buildTimingPatch({ ...timingForm(settings), startTime: ' 09:00 ', durationGroupMin: '10', breakBetweenMin: ' 2 ' }, settings))
      .toMatchObject({ success: true, data: { durationGroupMin: 10, breakBetweenMin: 2 } })
    expect(buildTimingPatch({ ...timingForm(settings), date: '', startTime: '', durationGroupMin: '' }, settings))
      .toMatchObject({ success: true, data: { date: null, startTime: null, durationGroupMin: null } })
    expect(buildTimingPatch({ ...timingForm(settings), durationGroupMin: '08' }, settings))
      .toMatchObject({ success: true, data: {} })
  })

  it('validates a real date and the field limits with Spanish field messages', () => {
    const parsed = buildTimingPatch({ date: '2026-02-29', startTime: '24:00', durationGroupMin: '241', breakBetweenMin: '' }, settings)
    if (parsed.success) throw new Error('Expected invalid timing settings')
    expect(describeTimingIssues(parsed.error.issues)).toEqual({
      fields: {
        date: 'Introduce una fecha válida.',
        startTime: 'Introduce una hora válida.',
        durationGroupMin: 'Introduce una duración de entre 1 y 240 minutos.',
        breakBetweenMin: 'Introduce una pausa de entre 0 y 120 minutos.',
      },
      message: 'Revisa los campos indicados.',
    })
  })

  it('falls back to form copy for unknown issues and maps server conflicts by action', () => {
    expect(describeTimingIssues([{ path: 'date', code: 'unrecognized_keys' }]))
      .toEqual({ fields: {}, message: 'Revisa los datos del formulario.' })
    expect(describeCalendarError({ error: 'matches_started' }, 'delete')).toContain('No se puede eliminar')
    expect(describeCalendarError({ error: 'matches_started' }, 'generate')).toContain('No se puede regenerar')
    expect(describeCalendarError({ error: 'match_not_editable' }, 'time')).toBe('Solo se puede editar un partido programado.')
    expect(describeCalendarError({ error: 'no_calendar' }, 'recalculate')).toBe('Todavía no hay partidos que recalcular.')
    expect(describeCalendarError({ error: 'timing_incomplete' }, 'recalculate'))
      .toBe('Completa la fecha, la hora de inicio y la duración de partido antes de recalcular las horas.')
  })

  it('considers a zero-minute break valid but requires date, start and duration for generated times', () => {
    expect(timingReady(settings)).toBe(true)
    for (const field of ['date', 'startTime', 'durationGroupMin'] as const) {
      expect(timingReady({ ...settings, [field]: null })).toBe(false)
    }
  })
})

describe('recalculation dialog copy', () => {
  it('announces the scheduled matches whose kickoff will change in singular and plural', () => {
    expect(recalculationMessage(1)).toBe('Se recalculará la hora de 1 partido programado.')
    expect(recalculationMessage(5)).toBe('Se recalcularán las horas de 5 partidos programados.')
  })

  it('announces the scheduled matches that will lose their kickoff in singular and plural', () => {
    expect(recalculationClearedMessage(1)).toBe('1 partido se quedará sin hora porque falta alguna duración.')
    expect(recalculationClearedMessage(3)).toBe('3 partidos se quedarán sin hora porque falta alguna duración.')
  })
})

const team = { id: 1, name: 'Cometas', badgePath: null, shirtColor: null }
const groupList: GroupListDto = {
  groups: [{ id: 1, tournamentId: 7, name: 'Grupo A', sortOrder: 1, teams: [team, { ...team, id: 2, name: 'Lunas' }] }],
  unassignedTeams: [],
}
const match: MatchDto = {
  id: 1, tournamentId: 7, stage: 'group', groupId: 1, roundNumber: 1, matchOrder: 1,
  homeTeam: team, awayTeam: { ...team, id: 2, name: 'Lunas' }, homeLabel: null, awayLabel: null,
  scheduledAt: '2026-12-18T08:00:00.000Z', status: 'scheduled', homeGoals: 0, awayGoals: 0, homeFouls: 0, awayFouls: 0,
}

describe('admin calendar availability', () => {
  it('allows generation or regeneration with scheduled group matches and valid assignments', () => {
    expect(calendarGenerationBlocks(groupList, calendarFixtureLocks([match]))).toEqual([])
  })

  it('separates started group matches from knockouts so only group starts block deletion', () => {
    expect(calendarFixtureLocks([{ ...match, stage: 'semifinal', status: 'finished' }]))
      .toEqual({ groupMatchesStarted: false, hasKnockoutMatches: true })
    for (const status of ['live', 'finished'] as const) {
      expect(calendarFixtureLocks([{ ...match, status }])).toEqual({ groupMatchesStarted: true, hasKnockoutMatches: false })
    }
  })

  it('reports the distinct generation blockers in server-check order', () => {
    const locks = calendarFixtureLocks([{ ...match, status: 'live' }, { ...match, stage: 'final' }])
    expect(calendarGenerationBlocks({ groups: [], unassignedTeams: [] }, calendarFixtureLocks([]))).toEqual(['no_groups'])
    expect(calendarGenerationBlocks({
      groups: groupList.groups.map(group => ({ ...group, teams: [] })), unassignedTeams: [team],
    }, locks)).toEqual(['unassigned_teams', 'group_too_small', 'matches_started', 'knockout_matches_exist'])
  })

  it('groups only group fixtures by round and keeps global order within rounds', () => {
    const rounds = calendarRounds([
      { ...match, id: 8, matchOrder: 8, roundNumber: null },
      { ...match, id: 5, matchOrder: 5, roundNumber: 2 },
      { ...match, id: 2, matchOrder: 2, groupId: 2 },
      { ...match, id: 9, matchOrder: 9, stage: 'final' },
      match,
    ])
    expect(rounds.map(round => [round.number, round.matches.map(item => item.id)]))
      .toEqual([[1, [1, 2]], [2, [5]], [null, [8]]])
  })

  it('requires a group calendar and a kickoff for every group fixture before publishing', () => {
    expect(publicationBlock([{ ...match, stage: 'final' }])).toBe('Genera el calendario de grupos antes de publicar.')
    expect(publicationBlock([match, { ...match, id: 2, scheduledAt: null }]))
      .toBe('Asigna una hora a todos los partidos de grupo antes de publicar.')
    expect(publicationBlock([match, { ...match, stage: 'final', scheduledAt: null }])).toBe('')
  })

  it('groups knockout fixtures by phase, sorting by match order and then by ID without moving group fixtures', () => {
    const fixtures: MatchDto[] = [
      { ...match, id: 8, matchOrder: 11, stage: 'final' },
      { ...match, id: 4, matchOrder: 9, stage: 'semifinal' },
      { ...match, id: 2, matchOrder: 10, stage: 'semifinal' },
      { ...match, id: 3, matchOrder: 9, stage: 'semifinal' },
      { ...match, id: 5, matchOrder: 5, stage: 'quarterfinal' },
      { ...match, id: 7, matchOrder: 10, stage: 'third_place' },
      match,
    ]
    expect(calendarKnockoutRounds(fixtures).map(round => [round.label, round.matches.map(item => item.id)])).toEqual([
      ['Cuartos', [5]], ['Semifinales', [3, 4, 2]], ['Tercer puesto', [7]], ['Final', [8]],
    ])
    expect(calendarKnockoutRounds([match])).toEqual([])
  })

  it('keeps provisional knockout labels and shows an unset time or a local date rollover', () => {
    const [round] = calendarKnockoutRounds([{
      ...match, stage: 'final', homeTeam: null, awayTeam: null,
      homeLabel: 'Ganador SF1', awayLabel: 'Ganador SF2', scheduledAt: null,
    }])
    const [fixture] = round.matches
    expect(matchSideName(fixture.homeTeam, fixture.homeLabel)).toBe('Ganador SF1')
    expect(matchSideName(fixture.awayTeam, fixture.awayLabel)).toBe('Ganador SF2')
    expect(matchSideName(fixture.homeTeam, null)).toBe('Por determinar')
    expect(kickoffLabel(fixture.scheduledAt, settings.date)).toBe('Sin hora')
    expect(kickoffLabel('2026-12-18T23:05:00.000Z', settings.date)).toBe('19 de diciembre de 2026 · 00:05')
  })
})

describe('Madrid kickoff conversion', () => {
  it('round-trips winter and summer dates through UTC, including crossing midnight', () => {
    for (const [date, time, scheduledAt] of [
      ['2026-12-18', '09:00', '2026-12-18T08:00:00.000Z'],
      ['2026-12-19', '00:05', '2026-12-18T23:05:00.000Z'],
      ['2026-07-12', '00:05', '2026-07-11T22:05:00.000Z'],
    ] as const) {
      expect(localKickoffToUtc({ date, time })).toEqual({ ok: true, scheduledAt })
      expect(kickoffToLocal(scheduledAt)).toEqual({ date, time })
    }
  })

  it('rejects nonexistent spring times and handles minutes on either side', () => {
    expect(localKickoffToUtc({ date: '2026-03-29', time: '02:30' }))
      .toEqual({ ok: false, message: 'Esa hora no existe en la zona horaria del torneo en esa fecha.' })
    expect(localKickoffToUtc({ date: '2026-03-29', time: '01:59' })).toEqual({ ok: true, scheduledAt: '2026-03-29T00:59:00.000Z' })
    expect(localKickoffToUtc({ date: '2026-03-29', time: '03:00' })).toEqual({ ok: true, scheduledAt: '2026-03-29T01:00:00.000Z' })
  })

  it('uses the first occurrence of an autumn overlap, while displaying either stored occurrence', () => {
    const local = { date: '2026-10-25', time: '02:30' }
    expect(localKickoffToUtc(local)).toEqual({ ok: true, scheduledAt: '2026-10-25T00:30:00.000Z' })
    expect(kickoffToLocal('2026-10-25T01:30:00.000Z')).toEqual(local)
    expect(localKickoffToUtc({ ...local, time: '03:00' })).toEqual({ ok: true, scheduledAt: '2026-10-25T02:00:00.000Z' })
  })

  it('clears only when both inputs are empty and rejects partial or invalid input', () => {
    expect(kickoffToLocal(null)).toEqual({ date: '', time: '' })
    expect(localKickoffToUtc({ date: '', time: '' })).toEqual({ ok: true, scheduledAt: null })
    expect(localKickoffToUtc({ date: '2026-12-18', time: '' }).ok).toBe(false)
    expect(localKickoffToUtc({ date: '2026-02-30', time: '09:00' }).ok).toBe(false)
  })

  it('labels kickoffs with the local date only when they fall off the tournament day', () => {
    expect(kickoffLabel(null, '2026-12-18')).toBe('Sin hora')
    expect(kickoffLabel(match.scheduledAt, '2026-12-18')).toBe('09:00')
    expect(kickoffLabel('2026-12-18T23:05:00.000Z', '2026-12-18')).toBe('19 de diciembre de 2026 · 00:05')
  })
})
