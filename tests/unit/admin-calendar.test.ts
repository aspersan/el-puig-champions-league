import { describe, expect, it } from 'vitest'
import type { MatchDto } from '../../server/services/calendar'
import type { GroupListDto } from '../../server/services/groups'
import {
  buildTimingPatch, calendarFixtureLocks, calendarGenerationBlocks, calendarRounds, describeCalendarError,
  describeTimingIssues, kickoffLabel, timingForm, timingReady,
  type TimingSettings,
} from '../../app/utils/admin-calendar'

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
  })

  it('considers a zero-minute break valid but requires date, start and duration for generated times', () => {
    expect(timingReady(settings)).toBe(true)
    for (const field of ['date', 'startTime', 'durationGroupMin'] as const) {
      expect(timingReady({ ...settings, [field]: null })).toBe(false)
    }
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

})

describe('Madrid kickoff labels', () => {
  it('labels kickoffs with the local date only when they fall off the tournament day', () => {
    expect(kickoffLabel(null, '2026-12-18')).toBe('Sin hora')
    expect(kickoffLabel(match.scheduledAt, '2026-12-18')).toBe('09:00')
    expect(kickoffLabel('2026-12-18T23:05:00.000Z', '2026-12-18')).toBe('19 de diciembre de 2026 · 00:05')
  })
})
